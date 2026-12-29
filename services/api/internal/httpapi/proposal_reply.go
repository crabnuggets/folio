package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"

	"github.com/crabnuggets/folio/services/api/internal/domain"
	"github.com/crabnuggets/folio/services/api/internal/store"
)

// The owner tells Claude what to change about the pending proposals, and Folio
// applies the answer to them. The browser keeps the files and the conversation and
// sends them with every message; Folio stores neither. See ADR 0016.
const (
	maxReplyTurns = 20
	maxReplyBytes = 256 << 10
)

type replyTurn struct {
	From string `json:"from"`
	Text string `json:"text"`
}
type replyInput struct {
	Message string `json:"message"`
	// DraftID is the proposal the owner is looking at, or empty.
	DraftID      string       `json:"draft_id"`
	Conversation []replyTurn  `json:"conversation"`
	Files        []importFile `json:"files"`
}

// proposalChange is what one message did to one proposal. Before is the proposal
// as it was, and nil for a new one.
type proposalChange struct {
	Outcome string               `json:"outcome"`
	Before  *domain.MonthlyDraft `json:"before"`
	Draft   domain.MonthlyDraft  `json:"draft"`
}
type replyResult struct {
	Reply   string           `json:"reply"`
	Changes []proposalChange `json:"changes"`
}

func (s *server) replyToProposals(w http.ResponseWriter, r *http.Request) {
	in, state, key, ok := claudeRequest[replyInput](s, w, r)
	if !ok {
		return
	}
	month := r.PathValue("month")
	text, err := replyText(state, month, in)
	if err != nil {
		writeError(w, r, err)
		return
	}
	blocks, err := importBlocks(in.Files)
	if err != nil {
		writeError(w, r, err)
		return
	}
	out, err := s.askClaude(r.Context(), key, append(blocks, anthropic.NewBetaTextBlock(text)))
	if err != nil {
		writeError(w, r, err)
		return
	}
	result := replyResult{Reply: strings.TrimSpace(out.Summary), Changes: []proposalChange{}}
	if len(out.Proposals)+len(out.Withdraw) > 0 {
		// Saving has its own time, so an answer that arrived late is not lost.
		ctx, done := context.WithTimeout(r.Context(), time.Minute)
		defer done()
		id := domain.NewID()
		// All of the changes are saved, or none: a charge moved between two proposals
		// is never in both or in neither. The stored result leaves out Claude's words.
		saved, _, err := s.store.Execute(ctx, s.owner, id, id, func(st *domain.State) (store.Result, error) {
			changes, err := applyReply(st, state, month, out)
			if err != nil {
				return store.Result{}, err
			}
			return store.JSON(200, changes, 0)
		})
		if err == nil {
			err = json.Unmarshal(saved.Body, &result.Changes)
		}
		if err != nil {
			writeError(w, r, err)
			return
		}
	}
	writeJSON(w, r, 200, result, 0)
}

// replyText checks the owner's message and puts it after what Claude needs to know.
func replyText(state *domain.State, month string, in replyInput) (string, error) {
	message := strings.TrimSpace(in.Message)
	if message == "" {
		return "", domain.Invalid("Write what Claude should change")
	}
	if len(message) > maxImportNote {
		return "", domain.Invalid("A message can have at most 2000 bytes")
	}
	size := 0
	for _, turn := range in.Conversation {
		if turn.From != "owner" && turn.From != "claude" {
			return "", domain.Invalid("Each message is from owner or claude")
		}
		size += len(turn.Text)
	}
	if len(in.Conversation) > maxReplyTurns || size > maxReplyBytes {
		return "", domain.Invalid("This conversation is too long")
	}
	known, err := knownToClaude(state, month)
	if err != nil {
		return "", err
	}
	text := "This is a reply.\n\n" + known
	if len(in.Conversation) > 0 {
		conversation, _ := json.Marshal(in.Conversation)
		text += "\n\nConversation so far:\n" + string(conversation)
	}
	if in.DraftID != "" {
		if d := state.MonthlyDrafts[in.DraftID]; d.State != "pending" || d.Month != month {
			return "", domain.Fail(409, "DRAFT_RESOLVED", "This proposal has already been reviewed")
		}
		text += "\n\nThe owner is looking at the pending proposal with id " + in.DraftID + "."
	}
	return text + "\n\nOwner's message:\n" + message, nil
}

// applyReply makes Claude's changes to the pending proposals. read is the state
// Claude was shown: a proposal the owner has changed since is not overwritten.
func applyReply(st, read *domain.State, month string, out importedOutput) ([]proposalChange, error) {
	changes := []proposalChange{}
	shown := func(id string) (domain.MonthlyDraft, error) {
		d, ok := read.MonthlyDrafts[strings.ToLower(id)]
		if !ok || d.Month != month || d.State != "pending" {
			return d, domain.Invalid("Claude tried to change a proposal that is not waiting")
		}
		return d, nil
	}
	apply := func(p importedProposal) error {
		input, itemID, err := p.draft(month)
		if err != nil {
			return err
		}
		if itemID != "" && st.MonthlySheet.Version != read.MonthlySheet.Version {
			// An amendment is compared with the entered values Claude was shown.
			return domain.CheckVersion(st.MonthlySheet.Version, read.MonthlySheet.Version)
		}
		if p.Revises != "" {
			before, err := shown(p.Revises)
			if err != nil {
				return err
			}
			draft, changed, err := st.ReviseMonthlyDraft(before.ID, input, itemID, before.Version)
			if err == nil && changed {
				changes = append(changes, proposalChange{"revised", &before, draft})
			}
			return err
		}
		input.SheetVersion = st.MonthlySheet.Version
		draft, err := st.ReplyMonthlyDraft(input, itemID)
		if err == nil {
			changes = append(changes, proposalChange{"created", nil, draft})
		}
		return err
	}
	for _, p := range out.Proposals {
		if err := apply(p); err != nil {
			return nil, replyError(p.Name, err)
		}
	}
	for _, id := range out.Withdraw {
		before, err := shown(id)
		if err == nil {
			var draft domain.MonthlyDraft
			if draft, err = st.WithdrawMonthlyDraft(before.ID, before.Version); err == nil {
				changes = append(changes, proposalChange{"withdrawn", &before, draft})
			}
		}
		if err != nil {
			return nil, replyError(before.Name, err)
		}
	}
	return changes, nil
}

// replyError tells the owner why none of Claude's changes were saved.
func replyError(name string, err error) error {
	var de *domain.Error
	if !errors.As(err, &de) {
		return err
	}
	if de.Code == "STALE_VERSION" || de.Code == "DRAFT_RESOLVED" {
		return domain.Fail(409, "PROPOSALS_CHANGED", "The sheet or a proposal changed while Claude was working, so nothing was saved. Send your message again")
	}
	if name == "" {
		name = "a proposal"
	}
	return domain.Fail(422, "REPLY_NOT_SAVED", fmt.Sprintf("Claude's change to %s could not be saved, so nothing changed. %s", name, ownerMessage(de)))
}
