package domain

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"reflect"
	"strconv"
	"strings"
)

type MonthlyDraftInput struct {
	Month        string `json:"month"`
	SectionID    string `json:"section_id"`
	Name         string `json:"name"`
	AmountMinor  *Money `json:"amount_minor"`
	Note         string `json:"note"`
	Evidence     string `json:"evidence"`
	SourceID     string `json:"source_id"`
	ExternalID   string `json:"external_id"`
	SheetVersion int64  `json:"sheet_version"`
	// Explanations break a money-out proposal into named parts, such as the
	// charges behind a card statement total. Accepting copies them to the row.
	Explanations []MonthlyExplanation `json:"explanations"`
	// RepeatMonthly makes the accepted item a monthly recurring item from Month,
	// with UsualAmountMinor as its suggestion. Only then may AmountMinor be blank.
	// A recurring item change uses both for the item's settings after the change.
	RepeatMonthly    bool   `json:"repeat_monthly"`
	UsualAmountMinor *Money `json:"usual_amount_minor"`
	// CategoryID is the category proposed for the item itself. It and each
	// explanation's category are one of the owner's or one of NewCategories.
	CategoryID string `json:"category_id,omitempty"`
	// Categories names categories when proposing. Staging turns the names into
	// IDs, so a stored proposal never has it.
	Categories *MonthlyDraftCategoryNames `json:"categories,omitempty"`
}

// MonthlyDraftCategoryNames gives the category of the item and of each
// explanation, in order, by name. An empty name proposes no category.
type MonthlyDraftCategoryNames struct {
	Item         string   `json:"item,omitempty"`
	Explanations []string `json:"explanations,omitempty"`
}
type MonthlyDraftEdit struct {
	SectionID    string               `json:"section_id"`
	Name         string               `json:"name"`
	AmountMinor  *Money               `json:"amount_minor"`
	Note         string               `json:"note"`
	Explanations []MonthlyExplanation `json:"explanations,omitzero"`
	// CategoryID sets the item's proposed category, or clears it when empty. Omitted keeps it.
	CategoryID *string `json:"category_id,omitempty"`
}
type MonthlyDraft struct {
	Meta
	MonthlyDraftInput
	// Amendment is set when the proposal changes an item that already has an
	// amount. Nil means the proposal fills a blank item or adds one.
	Amendment *MonthlyAmendment `json:"amendment"`
	// RecurrenceChange is set when the proposal changes an item's recurrence
	// settings from Month onward. SectionID, RepeatMonthly and UsualAmountMinor
	// then hold the settings after the change, and AmountMinor stays blank.
	RecurrenceChange *MonthlyRecurrenceChange `json:"recurrence_change"`
	State            string                   `json:"state"`
	AcceptedItemID   *string                  `json:"accepted_item_id"`
	ProposalHash     string                   `json:"proposal_hash"`
	// NewCategories are categories the proposal suggests that the owner did not
	// have when it was made. Accepting adds the ones the proposal still uses.
	NewCategories []MonthlyCategory `json:"new_categories,omitempty"`
}

// MonthlyRecurrenceChange keeps the settings a recurring item change was proposed
// against, so acceptance is refused once the owner has changed them.
type MonthlyRecurrenceChange struct {
	ItemID               string `json:"item_id"`
	BaseSectionID        string `json:"base_section_id"`
	BaseRepeatMonthly    bool   `json:"base_repeat_monthly"`
	BaseUsualAmountMinor *Money `json:"base_usual_amount_minor"`
}

// MonthlyRecurrenceInput asks for an item's complete recurrence settings from Month on.
type MonthlyRecurrenceInput struct {
	Month            string `json:"month"`
	ItemID           string `json:"item_id"`
	SectionID        string `json:"section_id"`
	RepeatMonthly    bool   `json:"repeat_monthly"`
	UsualAmountMinor *Money `json:"usual_amount_minor"`
	Note             string `json:"note"`
	Evidence         string `json:"evidence"`
	SheetVersion     int64  `json:"sheet_version"`
}

// MonthlyAmendment keeps the entered values a proposal was made against, so
// acceptance is refused once the owner has changed the item.
type MonthlyAmendment struct {
	ItemID           string               `json:"item_id"`
	BaseAmountMinor  Money                `json:"base_amount_minor"`
	BaseExplanations []MonthlyExplanation `json:"base_explanations"`
	BaseCategoryID   string               `json:"base_category_id,omitempty"`
}
type MonthlyDraftAccept struct {
	SheetVersion int64 `json:"sheet_version"`
}

func normalizeExplanations(in []MonthlyExplanation) []MonthlyExplanation {
	out := make([]MonthlyExplanation, len(in))
	for i, e := range in {
		out[i] = MonthlyExplanation{Name: monthlyName(e.Name), AmountMinor: e.AmountMinor, CategoryID: e.CategoryID}
	}
	return out
}

func (s *State) validateMonthlyProposal(month string) error {
	if !ValidMonth(month) {
		return Invalid("Invalid monthly sheet month")
	}
	if s.Settings.Currency != "SGD" {
		return Fail(409, "CURRENCY_LOCKED", "Monthly proposals require SGD settings")
	}
	return nil
}

func (s *State) validateMonthlyDraft(d MonthlyDraftInput) error {
	if err := s.validateMonthlyProposal(d.Month); err != nil {
		return err
	}
	section, err := s.monthlySection(d.SectionID)
	if err != nil {
		return err
	}
	if err := monthlyText(d.Name, d.Note, d.AmountMinor, d.UsualAmountMinor, d.RepeatMonthly); err != nil {
		return err
	}
	if d.AmountMinor == nil && !d.RepeatMonthly {
		return Invalid("Enter an amount, or set repeat_monthly to add a blank monthly recurring item")
	}
	if len(d.Explanations) > 0 && section.Direction != "out" {
		return Invalid("Only money out proposals can have explanations")
	}
	_, err = monthlyUnexplained(d.AmountMinor, d.Explanations)
	return err
}

func sameExplanations(a, b []MonthlyExplanation) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if monthlyNameKey(a[i].Name) != monthlyNameKey(b[i].Name) || a[i].AmountMinor != b[i].AmountMinor || a[i].CategoryID != b[i].CategoryID {
			return false
		}
	}
	return true
}

// proposalFingerprint covers what a proposal would change, not how the assistant
// worded its note or evidence, so a re-read of the same document matches.
func proposalFingerprint(in MonthlyDraftInput, itemID string, names MonthlyDraftCategoryNames) string {
	parts := []string{in.Month, in.SectionID, monthlyNameKey(in.Name), itemID, minorText(in.AmountMinor)}
	for _, e := range in.Explanations {
		parts = append(parts, monthlyNameKey(e.Name), strconv.FormatInt(int64(e.AmountMinor), 10))
	}
	// Proposals without recurrence keep the fingerprint they were stored with.
	var value any = parts
	if in.RepeatMonthly {
		value = []any{parts, "repeat_monthly", minorText(in.UsualAmountMinor)}
	}
	// Proposals without categories keep the fingerprint they were stored with.
	if names.Item != "" || len(names.Explanations) > 0 {
		keys := []string{monthlyNameKey(names.Item)}
		for _, name := range names.Explanations {
			keys = append(keys, monthlyNameKey(name))
		}
		value = []any{value, "categories", keys}
	}
	return fingerprint(value)
}

func recurrenceFingerprint(in MonthlyRecurrenceInput) string {
	return fingerprint([]any{"recurrence", in.Month, in.ItemID, in.SectionID, in.RepeatMonthly, minorText(in.UsualAmountMinor)})
}

func fingerprint(value any) string {
	data, _ := json.Marshal(value)
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:])
}

func minorText(amount *Money) string {
	if amount == nil {
		return ""
	}
	return strconv.FormatInt(int64(*amount), 10)
}

// minorValue describes an optional amount in error messages for the assistant.
func minorValue(amount *Money) any {
	if amount == nil {
		return "blank"
	}
	return int64(*amount)
}

// CreateMonthlyDraft stages a proposal to fill a blank item or add one, without
// materializing rows or changing totals. existing reports that the source was
// already proposed; the stored proposal is returned unchanged.
func (s *State) CreateMonthlyDraft(in MonthlyDraftInput) (d MonthlyDraft, existing bool, err error) {
	return s.stageMonthlyDraft(in, "", false)
}

// CreateMonthlyAmendment stages a proposal to change the amount or explanations of
// an item that already has an amount in the month. The explanations replace the
// item's breakdown. The item's name, section, note, and recurrence are kept.
func (s *State) CreateMonthlyAmendment(in MonthlyDraftInput, itemID string) (d MonthlyDraft, existing bool, err error) {
	return s.stageMonthlyDraft(in, itemID, false)
}

// ImportMonthlyDraft stages a proposal from a document the owner imported in Folio,
// as an amendment when itemID is set. Importing again is the owner's own act, so a
// proposal they rejected from the same source does not stand in the way.
func (s *State) ImportMonthlyDraft(in MonthlyDraftInput, itemID string) (d MonthlyDraft, existing bool, err error) {
	return s.stageMonthlyDraft(in, itemID, true)
}

// ReplyMonthlyDraft stages a further proposal the owner asked Claude for, as an
// amendment when itemID is set. A source can then have several, such as one bill
// split in two, so a source identity already in use gets a number.
func (s *State) ReplyMonthlyDraft(in MonthlyDraftInput, itemID string) (MonthlyDraft, error) {
	in.SourceID, in.ExternalID = strings.TrimSpace(in.SourceID), strings.TrimSpace(in.ExternalID)
	external := in.ExternalID
	for n := 2; s.proposalFrom(in.SourceID, in.ExternalID) != nil; n++ {
		in.ExternalID = fmt.Sprintf("%s #%d", external, n)
	}
	d, _, err := s.stageMonthlyDraft(in, itemID, false)
	return d, err
}

// proposalFrom returns the proposal made under a source identity, or nil. A rejected
// one is returned only when there is no other, and then the latest.
func (s *State) proposalFrom(sourceID, externalID string) *MonthlyDraft {
	var found *MonthlyDraft
	for _, d := range s.MonthlyDrafts {
		if d.SourceID == sourceID && d.ExternalID == externalID && (found == nil || found.State == "rejected" && (d.State != "rejected" || d.CreatedAt.After(found.CreatedAt))) {
			found = &d
		}
	}
	return found
}

// Source identity is durable even after editing, rejecting, accepting, or Undo.
// pastRejected proposes again from a source whose proposal the owner rejected.
func (s *State) stageMonthlyDraft(in MonthlyDraftInput, itemID string, pastRejected bool) (MonthlyDraft, bool, error) {
	in, names, err := cleanMonthlyDraft(in, itemID)
	if err != nil {
		return MonthlyDraft{}, false, err
	}
	digest := proposalFingerprint(in, itemID, names)
	if d := s.proposalFrom(in.SourceID, in.ExternalID); d != nil && !(pastRejected && d.State == "rejected") {
		if d.ProposalHash != digest {
			return MonthlyDraft{}, false, Fail(409, "SOURCE_CONFLICT", fmt.Sprintf("This source identity already belongs to a different %s proposal (id %s): %q for %s, amount_minor %v, with %d explanations. Tell the owner instead of proposing again. Propose under a new identity only if the owner asks for a separate proposal.", d.State, d.ID, d.Name, d.Month, minorValue(d.AmountMinor), len(d.Explanations)))
		}
		return *d, true, nil
	}
	in, amendment, suggested, err := s.resolveMonthlyDraft(in, itemID, names, nil)
	if err != nil {
		return MonthlyDraft{}, false, err
	}
	if err := CheckVersion(s.MonthlySheet.Version, in.SheetVersion); err != nil {
		return MonthlyDraft{}, false, err
	}
	d := MonthlyDraft{Meta: NewMeta(), MonthlyDraftInput: in, Amendment: amendment, State: "pending", ProposalHash: digest, NewCategories: suggested}
	s.MonthlyDrafts[d.ID] = d
	s.AuditChange("monthly_draft.created", d.ID, "", nil, d)
	return d, false, nil
}

// cleanMonthlyDraft normalizes and bounds a proposal's text, and returns its
// category names separately from the rest.
func cleanMonthlyDraft(in MonthlyDraftInput, itemID string) (MonthlyDraftInput, MonthlyDraftCategoryNames, error) {
	in.Name = monthlyName(in.Name)
	in.SourceID, in.ExternalID = strings.TrimSpace(in.SourceID), strings.TrimSpace(in.ExternalID)
	in.Explanations = normalizeExplanations(in.Explanations)
	if in.SourceID == "" || len(in.SourceID) > 120 || in.ExternalID == "" || len(in.ExternalID) > 500 || len(in.Evidence) > 4000 || len(in.Explanations) > 100 {
		return in, MonthlyDraftCategoryNames{}, Invalid("Provide bounded source identity, evidence, and at most 100 explanations")
	}
	if itemID != "" {
		// The item, not the assistant's wording, determines an amendment's name and section.
		in.SectionID, in.Name = "", ""
	}
	names, err := draftCategoryNames(in)
	in.Categories = nil
	return in, names, err
}

// resolveMonthlyDraft turns a cleaned proposal into what is stored: its categories
// by ID, the entered values it amends, and the categories it suggests. revised is
// the proposal it replaces, or nil for a new one.
func (s *State) resolveMonthlyDraft(in MonthlyDraftInput, itemID string, names MonthlyDraftCategoryNames, revised *MonthlyDraft) (MonthlyDraftInput, *MonthlyAmendment, []MonthlyCategory, error) {
	in, suggested, err := s.resolveDraftCategories(in, names, revised)
	if err != nil {
		return in, nil, nil, err
	}
	var amendment *MonthlyAmendment
	if itemID != "" {
		if in.AmountMinor == nil || in.RepeatMonthly || in.UsualAmountMinor != nil {
			return in, nil, nil, Invalid("An amendment needs the item's full amount and cannot change its recurrence")
		}
		if !ValidMonth(in.Month) {
			return in, nil, nil, Invalid("Invalid monthly sheet month")
		}
		row, ok := s.MonthlySheet.Rows[in.Month][itemID]
		if !ok || row.Removed {
			return in, nil, nil, NotFound()
		}
		if row.AmountMinor == nil {
			return in, nil, nil, Invalid("Only an item with an amount can be amended. Propose a monthly amount for the blank item instead")
		}
		item := s.MonthlySheet.Items[itemID]
		if *row.AmountMinor == *in.AmountMinor && sameExplanations(row.Explanations, in.Explanations) && (in.CategoryID == "" || in.CategoryID == item.CategoryID) {
			return in, nil, nil, Invalid("The amendment matches the entered amount, explanations and categories")
		}
		in.SectionID, in.Name = row.SectionID, item.Name
		amendment = &MonthlyAmendment{ItemID: itemID, BaseAmountMinor: *row.AmountMinor, BaseExplanations: append([]MonthlyExplanation{}, row.Explanations...), BaseCategoryID: item.CategoryID}
	}
	if err := s.validateMonthlyDraft(in); err != nil {
		return in, nil, nil, err
	}
	if in.RepeatMonthly {
		section, _ := s.monthlySection(in.SectionID)
		if item, exists := s.findMonthlyItem(in.Name, section.Direction, ""); exists {
			return in, nil, nil, Invalid(fmt.Sprintf("%q is already an item (id %s). Leave repeat_monthly unset to propose its amount, or use propose_recurring_item_change to change its recurrence", item.Name, item.ID))
		}
	}
	return in, amendment, suggested, nil
}

// ReviseMonthlyDraft replaces what a pending proposal would change, at the owner's
// request. It keeps the proposal's source identity, month and recurrence, and
// compares an amendment with the values entered now. Empty evidence keeps the
// proposal's own. changed is false when the revision says the same as before.
func (s *State) ReviseMonthlyDraft(id string, in MonthlyDraftInput, itemID string, expected int64) (d MonthlyDraft, changed bool, err error) {
	before, err := s.pendingMonthlyDraft(id, expected)
	if err != nil {
		return before, false, err
	}
	if before.RecurrenceChange != nil {
		return before, false, errRecurrenceChangeFixed
	}
	in.Month, in.SourceID, in.ExternalID, in.SheetVersion = before.Month, before.SourceID, before.ExternalID, before.SheetVersion
	in.RepeatMonthly, in.UsualAmountMinor = before.RepeatMonthly, before.UsualAmountMinor
	if strings.TrimSpace(in.Evidence) == "" {
		in.Evidence = before.Evidence
	}
	in, names, err := cleanMonthlyDraft(in, itemID)
	if err != nil {
		return before, false, err
	}
	in, amendment, suggested, err := s.resolveMonthlyDraft(in, itemID, names, &before)
	if err != nil {
		return before, false, err
	}
	d = before
	d.MonthlyDraftInput, d.Amendment = in, amendment
	if reflect.DeepEqual(d, before) {
		return before, false, nil
	}
	d.NewCategories = suggested
	d.Touch()
	s.MonthlyDrafts[id] = d
	s.AuditChange("monthly_draft.revised", id, "", before, d)
	return d, true, nil
}

// CreateMonthlyRecurrenceChange stages a proposal to change an item's recurrence
// settings from in.Month onward. It has no source identity: each item can have one
// pending change, and proposing the same change again returns it as existing.
func (s *State) CreateMonthlyRecurrenceChange(in MonthlyRecurrenceInput) (MonthlyDraft, bool, error) {
	if err := s.validateMonthlyProposal(in.Month); err != nil {
		return MonthlyDraft{}, false, err
	}
	if len(in.Evidence) > 4000 {
		return MonthlyDraft{}, false, Invalid("Evidence must contain at most 4000 bytes")
	}
	item, ok := s.MonthlySheet.Items[in.ItemID]
	if !ok {
		return MonthlyDraft{}, false, NotFound()
	}
	section, err := s.monthlySection(in.SectionID)
	if err != nil {
		return MonthlyDraft{}, false, err
	}
	if section.Direction != item.Direction {
		return MonthlyDraft{}, false, Invalid("An item can only move to a section on the same side of the sheet")
	}
	if err := monthlyText(item.Name, in.Note, nil, in.UsualAmountMinor, in.RepeatMonthly); err != nil {
		return MonthlyDraft{}, false, err
	}
	current := item.preference(in.Month)
	if current.Month == "" {
		return MonthlyDraft{}, false, Invalid(fmt.Sprintf("%q has no settings for %s yet. Choose a month on or after it first appeared", item.Name, in.Month))
	}
	digest := recurrenceFingerprint(in)
	for _, id := range sortedKeys(s.MonthlyDrafts) {
		d := s.MonthlyDrafts[id]
		if d.State != "pending" || d.RecurrenceChange == nil || d.RecurrenceChange.ItemID != in.ItemID {
			continue
		}
		if d.ProposalHash == digest {
			return d, true, nil
		}
		return MonthlyDraft{}, false, Fail(409, "PROPOSAL_PENDING", fmt.Sprintf("A different recurring item change for %q is pending (id %s): from %s, repeat_monthly %t, usual_amount_minor %v. Tell the owner to accept or reject it before proposing another.", d.Name, d.ID, d.Month, d.RepeatMonthly, minorValue(d.UsualAmountMinor)))
	}
	if current.SectionID == in.SectionID && current.RepeatMonthly == in.RepeatMonthly && sameMonthlyMoney(current.UsualAmountMinor, in.UsualAmountMinor) {
		return MonthlyDraft{}, false, Invalid("The proposal matches the item's current recurrence settings")
	}
	if err := CheckVersion(s.MonthlySheet.Version, in.SheetVersion); err != nil {
		return MonthlyDraft{}, false, err
	}
	d := MonthlyDraft{
		Meta:              NewMeta(),
		MonthlyDraftInput: MonthlyDraftInput{Month: in.Month, SectionID: in.SectionID, Name: item.Name, Note: in.Note, Evidence: in.Evidence, SheetVersion: in.SheetVersion, Explanations: []MonthlyExplanation{}, RepeatMonthly: in.RepeatMonthly, UsualAmountMinor: in.UsualAmountMinor},
		RecurrenceChange:  &MonthlyRecurrenceChange{ItemID: item.ID, BaseSectionID: current.SectionID, BaseRepeatMonthly: current.RepeatMonthly, BaseUsualAmountMinor: current.UsualAmountMinor},
		State:             "pending",
		ProposalHash:      digest,
	}
	s.MonthlyDrafts[d.ID] = d
	s.AuditChange("monthly_draft.created", d.ID, "", nil, d)
	return d, false, nil
}

func (s *State) pendingMonthlyDraft(id string, expected int64) (MonthlyDraft, error) {
	d, ok := s.MonthlyDrafts[id]
	if !ok {
		return d, NotFound()
	}
	if err := CheckVersion(d.Version, expected); err != nil {
		return d, err
	}
	if d.State != "pending" {
		return d, Fail(409, "DRAFT_RESOLVED", "This proposal has already been reviewed")
	}
	return d, nil
}

var errRecurrenceChangeFixed = Invalid("A recurring item change cannot be edited. Reject it, or accept it and change the item on the sheet")

func (s *State) EditMonthlyDraft(id string, in MonthlyDraftEdit, expected int64) (MonthlyDraft, error) {
	d, err := s.pendingMonthlyDraft(id, expected)
	if err != nil {
		return d, err
	}
	if d.RecurrenceChange != nil {
		return d, errRecurrenceChangeFixed
	}
	in.Name = monthlyName(in.Name)
	if d.Amendment != nil && (in.SectionID != d.SectionID || in.Name != d.Name) {
		return d, Invalid("An amendment's item name and section cannot change")
	}
	known := func(id string) bool {
		return id == "" || s.monthlyCategoryExists(id) || hasCategory(d.NewCategories, id)
	}
	// A category the owner removed after the proposal was staged is dropped, so
	// the rest of the proposal can still be edited.
	explanations := append([]MonthlyExplanation(nil), d.Explanations...)
	for i := range explanations {
		if !known(explanations[i].CategoryID) {
			explanations[i].CategoryID = ""
		}
	}
	if in.Explanations != nil {
		explanations = normalizeExplanations(in.Explanations)
	}
	if len(explanations) > 100 {
		return d, Invalid("A proposal can have at most 100 explanations")
	}
	category := d.CategoryID
	if !known(category) {
		category = ""
	}
	if in.CategoryID != nil {
		category = *in.CategoryID
	}
	for _, id := range append([]string{category}, explanationCategories(explanations)...) {
		if !known(id) {
			return d, Invalid("Choose a category from your list or from this proposal")
		}
	}
	if d.Amendment != nil && in.AmountMinor == nil {
		return d, Invalid("An amendment needs the item's full amount")
	}
	edited := d.MonthlyDraftInput
	edited.SectionID, edited.Name, edited.AmountMinor, edited.Note, edited.Explanations, edited.CategoryID = in.SectionID, in.Name, in.AmountMinor, in.Note, explanations, category
	if err = s.validateMonthlyDraft(edited); err != nil {
		return d, err
	}
	before := d
	d.MonthlyDraftInput = edited
	d.Touch()
	s.MonthlyDrafts[id] = d
	s.AuditChange("monthly_draft.edited", id, "", before, d)
	return d, nil
}
func (s *State) RejectMonthlyDraft(id string, expected int64) (MonthlyDraft, error) {
	return s.rejectMonthlyDraft(id, expected, "monthly_draft.rejected")
}

// WithdrawMonthlyDraft rejects a proposal because the owner asked Claude to drop it.
func (s *State) WithdrawMonthlyDraft(id string, expected int64) (MonthlyDraft, error) {
	if s.MonthlyDrafts[id].RecurrenceChange != nil {
		return MonthlyDraft{}, errRecurrenceChangeFixed
	}
	return s.rejectMonthlyDraft(id, expected, "monthly_draft.withdrawn")
}

func (s *State) rejectMonthlyDraft(id string, expected int64, action string) (MonthlyDraft, error) {
	d, err := s.pendingMonthlyDraft(id, expected)
	if err != nil {
		return d, err
	}
	before := d
	d.State = "rejected"
	d.Touch()
	s.MonthlyDrafts[id] = d
	s.AuditChange(action, id, "", before, d)
	return d, nil
}

// AcceptMonthlyDraft runs inside the same owner transaction as its retry response.
// Existing blank cells are filled while preserving recurrence; entered cells require
// an explicit edit through the sheet. Accepted sources stay consumed after Undo.
func (s *State) AcceptMonthlyDraft(id string, expected, sheetVersion int64) (MonthlySheet, error) {
	d, ok := s.MonthlyDrafts[id]
	if !ok {
		return MonthlySheet{}, NotFound()
	}
	if d.State == "accepted" {
		return s.GetMonthlySheet(d.Month)
	}
	if _, err := s.pendingMonthlyDraft(id, expected); err != nil {
		return MonthlySheet{}, err
	}
	if d.RecurrenceChange != nil {
		return s.acceptMonthlyRecurrenceChange(d, sheetVersion)
	}
	if err := s.validateMonthlyDraft(d.MonthlyDraftInput); err != nil {
		return MonthlySheet{}, err
	}
	if err := CheckVersion(s.MonthlySheet.Version, sheetVersion); err != nil {
		return MonthlySheet{}, err
	}
	section, _ := s.monthlySection(d.SectionID)
	item, exists := s.findMonthlyItem(d.Name, section.Direction, "")
	if d.Amendment == nil && exists && item.CategoryID != "" {
		// The owner's category for an item wins over a proposal that fills its amount,
		// so a category suggested only for the item is not added.
		d.CategoryID = ""
	}
	explanations, category, adopted := s.acceptedDraftCategories(d)
	var sheet MonthlySheet
	var err error
	if a := d.Amendment; a != nil {
		row, active := s.MonthlySheet.Rows[d.Month][a.ItemID]
		if !active || row.Removed || row.AmountMinor == nil || *row.AmountMinor != a.BaseAmountMinor || !sameExplanations(row.Explanations, a.BaseExplanations) {
			return MonthlySheet{}, Fail(409, "ITEM_CHANGED", "This item's amount or explanations changed after the amendment was proposed. Reject it, or ask for a new proposal against the current values")
		}
		item = s.MonthlySheet.Items[a.ItemID]
		if d.CategoryID != "" && item.CategoryID != a.BaseCategoryID {
			return MonthlySheet{}, Fail(409, "ITEM_CHANGED", "This item's category changed after the amendment was proposed. Reject it, or ask for a new proposal against the current values")
		}
		p := item.preference(d.Month)
		sheet, err = s.UpdateMonthlyItem(d.Month, item.ID, MonthlyItemUpdate{SectionID: row.SectionID, Name: item.Name, AmountMinor: d.AmountMinor, Note: row.Note, RepeatMonthly: p.RepeatMonthly, UsualAmountMinor: p.UsualAmountMinor, Explanations: explanations, CategoryID: category, NewCategories: adopted}, sheetVersion)
	} else if exists && d.RepeatMonthly {
		// Recurrence on an existing item is a recurring item change, so its settings are never overwritten here.
		return MonthlySheet{}, Fail(409, "ITEM_EXISTS", fmt.Sprintf("An item named %q now exists. Reject this proposal, and ask for an amount or a recurring item change for that item instead", item.Name))
	} else if row, active := s.MonthlySheet.Rows[d.Month][item.ID]; exists && active && !row.Removed {
		if row.AmountMinor != nil {
			return MonthlySheet{}, Fail(409, "ITEM_ALREADY_ENTERED", "This item already has an amount. Review it on the monthly sheet before accepting another proposal")
		}
		p := item.preference(d.Month)
		sheet, err = s.UpdateMonthlyItem(d.Month, item.ID, MonthlyItemUpdate{SectionID: d.SectionID, Name: item.Name, AmountMinor: d.AmountMinor, Note: d.Note, RepeatMonthly: p.RepeatMonthly, UsualAmountMinor: p.UsualAmountMinor, Explanations: explanations, CategoryID: category, NewCategories: adopted}, sheetVersion)
	} else {
		var repeat *bool
		if d.RepeatMonthly {
			repeat = &d.RepeatMonthly
		}
		sheet, err = s.AddMonthlyItem(d.Month, MonthlyItemInput{SectionID: d.SectionID, Name: d.Name, AmountMinor: d.AmountMinor, Note: d.Note, RepeatMonthly: repeat, UsualAmountMinor: d.UsualAmountMinor, Explanations: explanations, CategoryID: category, NewCategories: adopted}, sheetVersion)
	}
	if err != nil {
		return MonthlySheet{}, err
	}
	if d.Amendment == nil {
		item, _ = s.findMonthlyItem(d.Name, section.Direction, "")
	}
	before := d
	d.State = "accepted"
	d.AcceptedItemID = &item.ID
	d.Touch()
	s.MonthlyDrafts[id] = d
	s.AuditChange("monthly_draft.accepted", id, "", before, d)
	return sheet, nil
}

func (s *State) acceptMonthlyRecurrenceChange(d MonthlyDraft, sheetVersion int64) (MonthlySheet, error) {
	if err := s.validateMonthlyProposal(d.Month); err != nil {
		return MonthlySheet{}, err
	}
	if err := CheckVersion(s.MonthlySheet.Version, sheetVersion); err != nil {
		return MonthlySheet{}, err
	}
	rc := d.RecurrenceChange
	item, ok := s.MonthlySheet.Items[rc.ItemID]
	if !ok {
		return MonthlySheet{}, NotFound()
	}
	if p := item.preference(d.Month); p.SectionID != rc.BaseSectionID || p.RepeatMonthly != rc.BaseRepeatMonthly || !sameMonthlyMoney(p.UsualAmountMinor, rc.BaseUsualAmountMinor) {
		return MonthlySheet{}, Fail(409, "ITEM_CHANGED", "This item's recurrence settings changed after the proposal was made. Reject it, or ask for a new proposal against the current settings")
	}
	sheet, err := s.SetMonthlyRecurrence(d.Month, item.ID, d.SectionID, d.RepeatMonthly, d.UsualAmountMinor, sheetVersion)
	if err != nil {
		return MonthlySheet{}, err
	}
	before := d
	d.State = "accepted"
	d.AcceptedItemID = &item.ID
	d.Touch()
	s.MonthlyDrafts[d.ID] = d
	s.AuditChange("monthly_draft.accepted", d.ID, "", before, d)
	return sheet, nil
}

func hasCategory(categories []MonthlyCategory, id string) bool {
	for _, category := range categories {
		if category.ID == id {
			return true
		}
	}
	return false
}

func explanationCategories(explanations []MonthlyExplanation) []string {
	ids := make([]string, len(explanations))
	for i, explanation := range explanations {
		ids[i] = explanation.CategoryID
	}
	return ids
}

// draftCategoryNames returns the category names a proposal gave, with one entry
// per explanation or none at all.
func draftCategoryNames(in MonthlyDraftInput) (MonthlyDraftCategoryNames, error) {
	if in.Categories == nil {
		return MonthlyDraftCategoryNames{}, nil
	}
	if len(in.Categories.Explanations) != 0 && len(in.Categories.Explanations) != len(in.Explanations) {
		return MonthlyDraftCategoryNames{}, Invalid("Give one category name for each explanation")
	}
	names := MonthlyDraftCategoryNames{Item: monthlyName(in.Categories.Item)}
	named := names.Item != ""
	for _, name := range in.Categories.Explanations {
		names.Explanations = append(names.Explanations, monthlyName(name))
		named = named || monthlyName(name) != ""
	}
	if !named {
		return MonthlyDraftCategoryNames{}, nil
	}
	for _, name := range append([]string{names.Item}, names.Explanations...) {
		if len(name) > 60 {
			return names, Invalid("Category name must contain at most 60 bytes")
		}
	}
	return names, nil
}

// resolveDraftCategories turns category names into the owner's categories, and
// returns the names the owner does not have as suggestions. An explanation
// proposed without a category takes the one its name had most recently. A revision
// instead leaves it without one, and keeps the IDs revised gave its suggestions.
func (s *State) resolveDraftCategories(in MonthlyDraftInput, names MonthlyDraftCategoryNames, revised *MonthlyDraft) (MonthlyDraftInput, []MonthlyCategory, error) {
	var suggested []MonthlyCategory
	resolve := func(name string) string {
		if name == "" {
			return ""
		}
		if category, ok := s.monthlyCategoryNamed(name); ok {
			return category.ID
		}
		for _, category := range suggested {
			if monthlyNameKey(category.Name) == monthlyNameKey(name) {
				return category.ID
			}
		}
		fresh := MonthlyCategory{NewID(), name}
		if revised != nil {
			for _, category := range revised.NewCategories {
				if monthlyNameKey(category.Name) == monthlyNameKey(name) {
					fresh = category
				}
			}
		}
		suggested = append(suggested, fresh)
		return suggested[len(suggested)-1].ID
	}
	in.CategoryID = resolve(names.Item)
	remembered := map[string]string{}
	if revised == nil {
		remembered = s.rememberedMonthlyCategories()
	}
	in.Explanations = append([]MonthlyExplanation{}, in.Explanations...)
	for i := range in.Explanations {
		in.Explanations[i].CategoryID = ""
		if i < len(names.Explanations) {
			in.Explanations[i].CategoryID = resolve(names.Explanations[i])
		}
		if in.Explanations[i].CategoryID == "" {
			in.Explanations[i].CategoryID = remembered[monthlyNameKey(in.Explanations[i].Name)]
		}
	}
	if len(s.MonthlySheet.Categories)+len(suggested) > 100 {
		return in, nil, Invalid("The owner can have at most 100 categories. Reuse the categories from read_monthly_sheet")
	}
	return in, suggested, nil
}

// acceptedDraftCategories returns a proposal's explanations and item category as
// they go onto the sheet, with the suggested categories that acceptance adds.
// A suggestion the owner has since added by name uses the owner's category, and
// a category the owner has since removed is dropped.
func (s *State) acceptedDraftCategories(d MonthlyDraft) ([]MonthlyExplanation, *string, []MonthlyCategory) {
	var adopted []MonthlyCategory
	resolve := func(id string) string {
		if id == "" || s.monthlyCategoryExists(id) {
			return id
		}
		for _, category := range d.NewCategories {
			if category.ID != id {
				continue
			}
			if existing, ok := s.monthlyCategoryNamed(category.Name); ok {
				return existing.ID
			}
			if !hasCategory(adopted, id) {
				adopted = append(adopted, category)
			}
			return id
		}
		return ""
	}
	explanations := append([]MonthlyExplanation{}, d.Explanations...)
	for i := range explanations {
		explanations[i].CategoryID = resolve(explanations[i].CategoryID)
	}
	var category *string
	if id := resolve(d.CategoryID); id != "" {
		category = &id
	}
	return explanations, category, adopted
}
