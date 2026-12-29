package httpapi_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/crabnuggets/folio/services/api/internal/domain"
)

const replyPath = monthlyPath + "/proposals/reply"

// revise repeats a proposal as Claude was shown it, so an answer can change part of it.
func revise(shown map[string]any, changes map[string]any) map[string]any {
	p := map[string]any{"revises": shown["id"]}
	for _, key := range []string{"kind", "section_id", "name", "item_id", "amount_minor", "note", "evidence", "source_id", "external_id", "category", "explanations"} {
		p[key] = shown[key]
	}
	for key, value := range changes {
		p[key] = value
	}
	return p
}

// syntheticReply answers the messages that the browser tests also send.
func syntheticReply(call claudeCall) claudeReply {
	answer := map[string]any{"summary": "A card statement.", "proposals": []any{}, "withdraw": []any{}}
	reply := claudeReply{output: answer}
	message := strings.ToLower(call.message())
	if strings.HasPrefix(message, "slow: ") {
		reply.delay, message = 2*time.Second, message[6:]
	}
	var card, gifts map[string]any
	for _, p := range call.pending() {
		if p["name"] == "Gifts" {
			gifts = p
		} else {
			card = p
		}
	}
	switch message {
	case "split the gift out":
		parts := card["explanations"].([]any)
		answer["summary"] = "Moved The Paper Bunny to its own item."
		answer["proposals"] = []any{
			revise(card, map[string]any{"amount_minor": "49328", "explanations": []any{parts[0], parts[2]}}),
			revise(card, map[string]any{"revises": "", "name": "Gifts", "amount_minor": "14890", "explanations": []any{parts[1]}}),
		}
	case "impossible":
		answer["proposals"] = []any{revise(card, map[string]any{"amount_minor": "1"})}
	case "drop this one":
		answer["summary"], answer["withdraw"] = "Dropped Gifts.", []any{gifts["id"]}
	}
	return reply
}

func pendingDrafts(t *testing.T, h *harness) []any {
	t.Helper()
	return expect(t, h.request(t, http.MethodGet, "/api/v1/monthly-drafts?month=2026-10", nil, "", ""), 200, "MonthlyDraftPage")["items"].([]any)
}

func TestReplyChangesPendingProposals(t *testing.T) {
	stub := newClaudeStub(func(call claudeCall) claudeReply {
		switch call.message() {
		case "":
			return claudeReply{output: syntheticStatement()}
		case "What is this?", "Split the gift out":
			return syntheticReply(call)
		}
		// Merge: one proposal takes everything back, the other is withdrawn.
		var card, gifts map[string]any
		for _, p := range call.pending() {
			if p["name"] == "Gifts" {
				gifts = p
			} else {
				card = p
			}
		}
		return claudeReply{output: map[string]any{"summary": "Merged.", "withdraw": []any{gifts["id"]}, "proposals": []any{revise(card, map[string]any{"amount_minor": "64218"})}}}
	})
	h := importHarness(t, stub, syntheticSecret)
	opened := sheetResponse(t, h.request(t, http.MethodPost, monthlyPath+"/open", map[string]any{}, domain.NewID(), ""))
	saveKey(t, h)
	files := importBody("")["files"]
	imported := expect(t, h.request(t, http.MethodPost, monthlyPath+"/import", importBody(""), "", ""), 200, "ImportResult")
	original := imported["proposals"].([]any)[0].(map[string]any)["draft"].(map[string]any)

	secret := "This sentence must never be stored"
	split := expect(t, h.request(t, http.MethodPost, replyPath, map[string]any{"message": " Split the gift out ", "draft_id": original["id"], "files": files, "conversation": []map[string]any{{"from": "owner", "text": "Imported statement.png"}, {"from": "claude", "text": secret}}}, "", ""), 200, "ReplyResult")
	changes := split["changes"].([]any)
	if len(changes) != 2 || split["reply"] != "Moved The Paper Bunny to its own item." {
		t.Fatalf("split: %v", split)
	}
	revised, created := changes[0].(map[string]any), changes[1].(map[string]any)
	card, gifts := revised["draft"].(map[string]any), created["draft"].(map[string]any)
	if revised["outcome"] != "revised" || card["id"] != original["id"] || card["amount_minor"] != "49328" || revised["before"].(map[string]any)["amount_minor"] != "64218" ||
		created["outcome"] != "created" || created["before"] != nil || gifts["name"] != "Gifts" || gifts["external_id"] != "1234:2026-11-21 #2" {
		t.Fatalf("split: %v", changes)
	}
	// Claude sees the files first and marked for the cache, then the current proposals and the conversation.
	calls := stub.seen()
	contents := func(call claudeCall) []any {
		return call.body["messages"].([]any)[0].(map[string]any)["content"].([]any)
	}
	file := contents(calls[1])[0].(map[string]any)
	if cache, _ := file["cache_control"].(map[string]any); cache["ttl"] != "1h" || file["type"] != "image" {
		t.Fatalf("file block: %v", file["cache_control"])
	}
	for _, part := range []string{"system", "output_config", "model"} {
		if a, b := encode(t, calls[0].body[part]), encode(t, calls[1].body[part]); !bytes.Equal(a, b) {
			t.Fatalf("a reply changed %s, so the files are never read from the cache", part)
		}
	}
	if text := calls[1].text(); !strings.Contains(text, secret) || !strings.Contains(text, "looking at the pending proposal with id "+original["id"].(string)) || !strings.Contains(text, `"category":"Stationery gifts"`) {
		t.Fatalf("reply to Claude: %s", text)
	}

	merged := expect(t, h.request(t, http.MethodPost, replyPath, map[string]any{"message": "Merge them"}, "", ""), 200, "ReplyResult")
	if changes = merged["changes"].([]any); len(changes) != 2 || changes[1].(map[string]any)["outcome"] != "withdrawn" || len(pendingDrafts(t, h)) != 1 {
		t.Fatalf("merge: %v", merged)
	}
	if answer := expect(t, h.request(t, http.MethodPost, replyPath, map[string]any{"message": "What is this?"}, "", ""), 200, "ReplyResult"); answer["reply"] != "A card statement." || len(answer["changes"].([]any)) != 0 {
		t.Fatalf("question: %v", answer)
	}
	// Only acceptance changes the sheet, and nothing Claude or the owner said is kept.
	if sheet := sheetResponse(t, h.request(t, http.MethodGet, monthlyPath, nil, "", "")); sheet.Version != opened.Version {
		t.Fatal("a reply changed the sheet")
	}
	if export := h.request(t, http.MethodGet, "/api/v1/exports", nil, "", ""); bytes.Contains(export.body, []byte(secret)) || bytes.Contains(export.body, []byte("Merged.")) || bytes.Contains(export.body, []byte("Merge them")) {
		t.Fatal("the conversation was stored")
	}
}

func TestReplySavesEverythingOrNothing(t *testing.T) {
	var h *harness
	stub := newClaudeStub(func(call claudeCall) claudeReply {
		if call.message() == "" {
			return claudeReply{output: syntheticStatement()}
		}
		card := call.pending()[0]
		good := revise(card, map[string]any{"name": "Renamed card"})
		switch call.message() {
		case "one bad change":
			return claudeReply{output: map[string]any{"summary": "Done.", "withdraw": []any{}, "proposals": []any{good, revise(card, map[string]any{"revises": "", "name": "Too little", "amount_minor": "1"})}}}
		case "unknown proposal":
			return claudeReply{output: map[string]any{"summary": "Done.", "withdraw": []any{domain.NewID()}, "proposals": []any{good}}}
		case "busy":
			return claudeReply{status: 429}
		}
		// The owner edits the proposal somewhere else while Claude is working.
		edit := map[string]any{"section_id": card["section_id"], "name": "Owner's name", "amount_minor": card["amount_minor"], "note": ""}
		if response := h.request(t, http.MethodPut, "/api/v1/monthly-drafts/"+card["id"].(string), edit, domain.NewID(), `"1"`); response.status != 200 {
			t.Errorf("edit: %d %s", response.status, response.body)
		}
		return claudeReply{output: map[string]any{"summary": "Done.", "withdraw": []any{}, "proposals": []any{good}}}
	})
	h = importHarness(t, stub, syntheticSecret)
	assertError(t, h.request(t, http.MethodPost, replyPath, map[string]any{"message": "hello"}, "", ""), 409, "CLAUDE_KEY_MISSING")
	saveKey(t, h)
	expect(t, h.request(t, http.MethodPost, monthlyPath+"/import", importBody(""), "", ""), 200, "ImportResult")
	name := func() any { return pendingDrafts(t, h)[0].(map[string]any)["name"] }
	for _, c := range []struct {
		message, code string
		status        int
	}{{"one bad change", "REPLY_NOT_SAVED", 422}, {"unknown proposal", "REPLY_NOT_SAVED", 422}, {"busy", "CLAUDE_BUSY", 503}} {
		assertError(t, h.request(t, http.MethodPost, replyPath, map[string]any{"message": c.message}, "", ""), c.status, c.code)
		if drafts := pendingDrafts(t, h); len(drafts) != 1 || name() != "Synthetic Cashback Card" {
			t.Fatalf("%s saved part of the answer: %v", c.message, drafts)
		}
	}
	assertError(t, h.request(t, http.MethodPost, replyPath, map[string]any{"message": "rename"}, "", ""), 409, "PROPOSALS_CHANGED")
	if name() != "Owner's name" {
		t.Fatalf("Claude overwrote the owner's edit: %v", name())
	}
	calls := len(stub.seen())
	for _, body := range []map[string]any{{"message": " "}, {"message": strings.Repeat("n", 2001)}, {"message": "hi", "conversation": []map[string]any{{"from": "system", "text": "x"}}}} {
		assertError(t, h.request(t, http.MethodPost, replyPath, body, "", ""), 422, "VALIDATION_FAILED")
	}
	assertError(t, h.request(t, http.MethodPost, replyPath, map[string]any{"message": "hi", "draft_id": domain.NewID()}, "", ""), 409, "DRAFT_RESOLVED")
	if len(stub.seen()) != calls {
		t.Fatal("a refused message was sent to Claude")
	}
}

func TestImportAgainAfterRejecting(t *testing.T) {
	amount := "64218"
	stub := newClaudeStub(func(claudeCall) claudeReply {
		answer := syntheticStatement()
		answer["proposals"].([]map[string]any)[0]["amount_minor"] = amount
		return claudeReply{output: answer}
	})
	h := importHarness(t, stub, syntheticSecret)
	saveKey(t, h)
	run := func() map[string]any {
		return expect(t, h.request(t, http.MethodPost, monthlyPath+"/import", importBody(""), "", ""), 200, "ImportResult")
	}
	first := run()["proposals"].([]any)[0].(map[string]any)["draft"].(map[string]any)
	amount = "64300"
	if waiting := run(); len(waiting["problems"].([]any)) != 1 {
		t.Fatalf("a different reading replaced a waiting proposal: %v", waiting)
	}
	for _, amount = range []string{"64300", "64218"} {
		waiting := pendingDrafts(t, h)[0].(map[string]any)
		expect(t, h.request(t, http.MethodPost, "/api/v1/monthly-drafts/"+waiting["id"].(string)+"/reject", map[string]any{}, domain.NewID(), `"1"`), 200, "MonthlyDraft")
		again := run()["proposals"].([]any)
		if len(again) != 1 || again[0].(map[string]any)["outcome"] != "created" || again[0].(map[string]any)["draft"].(map[string]any)["id"] == first["id"] {
			t.Fatalf("import after rejecting: %v", again)
		}
	}
}

func encode(t *testing.T, value any) []byte {
	t.Helper()
	encoded, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return encoded
}
