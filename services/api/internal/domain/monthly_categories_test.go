package domain

import (
	"encoding/json"
	"testing"
)

const (
	categoryFood      = "00000000-0000-4000-8000-000000000106"
	categoryGroceries = "00000000-0000-4000-8000-000000000107"
	categoryTravel    = "00000000-0000-4000-8000-000000000118"
)

func categoryNamed(s *State, name string) string {
	category, _ := s.monthlyCategoryNamed(name)
	return category.ID
}

func TestMonthlyCategoriesStartWithDefaultsForNewAndExistingOwners(t *testing.T) {
	if got := NewState().MonthlySheet.Categories; len(got) != 18 || got[5].ID != categoryFood || got[5].Name != "Food and drink" {
		t.Fatalf("unexpected default categories: %+v", got)
	}
	// A document saved before categories existed has no list of its own.
	legacy := NewState()
	monthlyCheck(t, json.Unmarshal([]byte(`{"monthly_sheet":{"version":7,"sections":[],"items":{},"rows":{}}}`), legacy))
	if legacy.MonthlySheet.Version != 7 || len(legacy.MonthlySheet.Categories) != 18 {
		t.Fatal("an existing owner did not start with the default categories")
	}
	// An owner who removed every category keeps an empty list.
	emptied := NewState()
	monthlyCheck(t, json.Unmarshal([]byte(`{"monthly_sheet":{"version":7,"sections":[],"categories":[],"items":{},"rows":{}}}`), emptied))
	if len(emptied.MonthlySheet.Categories) != 0 {
		t.Fatal("the defaults came back after the owner removed every category")
	}
}

func TestMonthlyCategoriesOnItemsAndExplanations(t *testing.T) {
	s := NewState()
	mum := monthlyAdd(t, s, "2026-11", monthlyRecurring, "Allowance for Mum", monthlyAmount(20000), true, nil)
	card := monthlyAdd(t, s, "2026-11", monthlyCards, "Card", monthlyAmount(5000), false, nil)
	family := categoryNamed(s, "family")
	update := monthlyUpdate(t, s, "2026-11", mum)
	update.CategoryID = &family
	sheet, err := s.UpdateMonthlyItem("2026-11", mum, update, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	if len(sheet.Categories) != 18 || sheet.Categories[0].Name != "Cashback and rebates" {
		t.Fatal("the sheet does not list the categories by name")
	}
	// An update that leaves the category out keeps it.
	_, err = s.UpdateMonthlyItem("2026-11", mum, monthlyUpdate(t, s, "2026-11", mum), s.MonthlySheet.Version)
	monthlyCheck(t, err)
	next, err := s.OpenMonthlySheet("2026-12")
	monthlyCheck(t, err)
	if item := next.Sections[2].Items[0]; item.CategoryID == nil || *item.CategoryID != family {
		t.Fatal("the item's category did not carry into the next month")
	}
	update = monthlyUpdate(t, s, "2026-11", card)
	update.Explanations = []MonthlyExplanation{{Name: "Hawker", AmountMinor: 1200, CategoryID: categoryFood}, {Name: "Unknown shop", AmountMinor: 800}}
	_, err = s.UpdateMonthlyItem("2026-11", card, update, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	update.Explanations = []MonthlyExplanation{{Name: "Hawker", AmountMinor: 1200, CategoryID: NewID()}}
	_, err = s.UpdateMonthlyItem("2026-11", card, update, s.MonthlySheet.Version)
	aeErrorCode(t, err, "VALIDATION_FAILED")
	unknown := NewID()
	update = monthlyUpdate(t, s, "2026-11", mum)
	update.CategoryID = &unknown
	_, err = s.UpdateMonthlyItem("2026-11", mum, update, s.MonthlySheet.Version)
	aeErrorCode(t, err, "VALIDATION_FAILED")

	_, err = s.CreateMonthlyCategory("2026-11", MonthlyCategoryInput{"  FAMILY "}, s.MonthlySheet.Version)
	aeErrorCode(t, err, "CATEGORY_NAME_EXISTS")
	_, err = s.RenameMonthlyCategory("2026-11", categoryFood, MonthlyCategoryInput{"Family"}, s.MonthlySheet.Version)
	aeErrorCode(t, err, "CATEGORY_NAME_EXISTS")
	_, err = s.CreateMonthlyCategory("2026-11", MonthlyCategoryInput{" "}, s.MonthlySheet.Version)
	aeErrorCode(t, err, "VALIDATION_FAILED")
	_, err = s.RenameMonthlyCategory("2026-11", categoryFood, MonthlyCategoryInput{"Eating out"}, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	if s.MonthlySheet.Rows["2026-11"][card].Explanations[0].CategoryID != categoryFood || categoryNamed(s, "eating out") != categoryFood {
		t.Fatal("renaming a category lost what used it")
	}
	money := s.MonthlySheet.Rows["2026-11"][mum].AmountMinor
	sheet, err = s.RemoveMonthlyCategory("2026-11", family, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	_, err = s.RemoveMonthlyCategory("2026-11", categoryFood, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	if s.MonthlySheet.Items[mum].CategoryID != "" || s.MonthlySheet.Rows["2026-11"][card].Explanations[0].CategoryID != "" || len(s.MonthlySheet.Categories) != 16 {
		t.Fatal("removing a category left it in use")
	}
	if *s.MonthlySheet.Rows["2026-11"][mum].AmountMinor != *money || sheet.MoneyOutMinor != 25000 {
		t.Fatal("removing a category changed an amount")
	}
	_, err = s.RemoveMonthlyCategory("2026-11", family, s.MonthlySheet.Version)
	aeErrorCode(t, err, "NOT_FOUND")
	sheet, err = s.GetMonthlySheet("2026-11")
	monthlyCheck(t, err)
	sheet, err = s.UndoMonthlySheet("2026-11", MonthlyUndoInput{s.MonthlySheet.Undo.Token}, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	if categoryNamed(s, "Eating out") != categoryFood || s.MonthlySheet.Rows["2026-11"][card].Explanations[0].CategoryID != categoryFood {
		t.Fatal("Undo did not bring the removed category back")
	}
	// A change saved before categories existed has no list to restore.
	s.MonthlySheet.Undo.Before.Categories = nil
	s.MonthlySheet.Undo.Version = s.MonthlySheet.Version
	_, err = s.UndoMonthlySheet("2026-11", MonthlyUndoInput{s.MonthlySheet.Undo.Token}, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	if len(s.MonthlySheet.Categories) != 17 {
		t.Fatal("Undo of an older change emptied the category list")
	}
}

func categorised(s *State, external string, names ...string) MonthlyDraftInput {
	in := proposal(s, external)
	in.AmountMinor = monthlyAmount(5000)
	in.Explanations = []MonthlyExplanation{{Name: "Hawker", AmountMinor: 1200}, {Name: "Paper shop", AmountMinor: 800}, {Name: "Mystery", AmountMinor: 500}}
	in.Categories = &MonthlyDraftCategoryNames{Explanations: names}
	return in
}

func TestMonthlyProposalSuggestsAndAdoptsCategories(t *testing.T) {
	s := NewState()
	in := categorised(s, "one", " food AND drink ", "Gifts", "")
	d, existing, err := s.CreateMonthlyDraft(in)
	monthlyCheck(t, err)
	if existing || d.Categories != nil || len(d.NewCategories) != 1 || d.NewCategories[0].Name != "Gifts" {
		t.Fatalf("unexpected suggestions: %+v", d.NewCategories)
	}
	gifts := d.NewCategories[0].ID
	if d.Explanations[0].CategoryID != categoryFood || d.Explanations[1].CategoryID != gifts || d.Explanations[2].CategoryID != "" {
		t.Fatalf("category names did not resolve: %+v", d.Explanations)
	}
	if len(s.MonthlySheet.Categories) != 18 {
		t.Fatal("staging a proposal added a category")
	}
	again, existing, err := s.CreateMonthlyDraft(categorised(s, "one", "Food and drink", "gifts", ""))
	monthlyCheck(t, err)
	if !existing || again.ID != d.ID {
		t.Fatal("the same proposal was not recognized")
	}
	_, _, err = s.CreateMonthlyDraft(categorised(s, "one", "Food and drink", "Shopping", ""))
	aeErrorCode(t, err, "SOURCE_CONFLICT")
	_, _, err = s.CreateMonthlyDraft(categorised(s, "two", "Food and drink"))
	aeErrorCode(t, err, "VALIDATION_FAILED")

	// The owner can correct a category before accepting, but only to a known one.
	edit := MonthlyDraftEdit{SectionID: d.SectionID, Name: d.Name, AmountMinor: d.AmountMinor, Note: d.Note, Explanations: append([]MonthlyExplanation{}, d.Explanations...)}
	edit.Explanations[2].CategoryID = NewID()
	_, err = s.EditMonthlyDraft(d.ID, edit, d.Version)
	aeErrorCode(t, err, "VALIDATION_FAILED")
	edit.Explanations[2].CategoryID = categoryTravel
	d, err = s.EditMonthlyDraft(d.ID, edit, d.Version)
	monthlyCheck(t, err)

	sheet, err := s.AcceptMonthlyDraft(d.ID, d.Version, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	item := sheet.Sections[3].Items[0]
	if categoryNamed(s, "Gifts") != gifts || item.Explanations[1].CategoryID != gifts || item.Explanations[2].CategoryID != categoryTravel || len(sheet.Categories) != 19 {
		t.Fatal("accepting did not add the suggested category")
	}
	_, err = s.UndoMonthlySheet(in.Month, MonthlyUndoInput{*sheet.UndoToken}, sheet.Version)
	monthlyCheck(t, err)
	if len(s.MonthlySheet.Categories) != 18 {
		t.Fatal("Undo of the acceptance kept the suggested category")
	}
}

func TestMonthlyProposalCategoriesFollowTheOwner(t *testing.T) {
	s := NewState()
	first, _, err := s.CreateMonthlyDraft(categorised(s, "one", "Food and drink", "Gifts", "Travel"))
	monthlyCheck(t, err)
	// Before accepting, the owner adds the suggested name and removes a category the proposal uses.
	_, err = s.CreateMonthlyCategory("2026-11", MonthlyCategoryInput{"gifts"}, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	_, err = s.RemoveMonthlyCategory("2026-11", categoryTravel, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	sheet, err := s.AcceptMonthlyDraft(first.ID, first.Version, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	parts := sheet.Sections[3].Items[0].Explanations
	if parts[1].CategoryID != categoryNamed(s, "gifts") || parts[2].CategoryID != "" || len(sheet.Categories) != 18 {
		t.Fatalf("acceptance did not follow the owner's categories: %+v", parts)
	}
	// A later proposal that names no category takes the one the name had last.
	in := categorised(s, "december")
	in.Month, in.Categories = "2026-12", nil
	in.SheetVersion = s.MonthlySheet.Version
	later, _, err := s.CreateMonthlyDraft(in)
	monthlyCheck(t, err)
	if later.Explanations[0].CategoryID != categoryFood || later.Explanations[2].CategoryID != "" || len(later.NewCategories) != 0 {
		t.Fatalf("the remembered category was not proposed: %+v", later.Explanations)
	}
	// A proposal without categories keeps the fingerprint it had before categories existed.
	plain := proposal(s, "plain")
	if proposalFingerprint(plain, "", MonthlyDraftCategoryNames{}) != fingerprint([]string{plain.Month, plain.SectionID, monthlyNameKey(plain.Name), "", "1250"}) {
		t.Fatal("the fingerprint of a proposal without categories changed")
	}
}

func TestMonthlyAmendmentCanChangeOnlyCategories(t *testing.T) {
	s := NewState()
	savings := monthlyAdd(t, s, "2026-11", monthlyRecurring, "BTO savings", monthlyAmount(120000), true, nil)
	amend := func(external, category string) (MonthlyDraft, error) {
		in := MonthlyDraftInput{Month: "2026-11", AmountMinor: monthlyAmount(120000), SourceID: "chat", ExternalID: external, SheetVersion: s.MonthlySheet.Version, Categories: &MonthlyDraftCategoryNames{Item: category}}
		d, _, err := s.CreateMonthlyAmendment(in, savings)
		return d, err
	}
	_, err := amend("none", "")
	aeErrorCode(t, err, "VALIDATION_FAILED")
	d, err := amend("savings", "Savings and investments")
	monthlyCheck(t, err)
	_, err = s.AcceptMonthlyDraft(d.ID, d.Version, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	if s.MonthlySheet.Items[savings].CategoryID != categoryNamed(s, "Savings and investments") || *s.MonthlySheet.Rows["2026-11"][savings].AmountMinor != 120000 {
		t.Fatal("the amendment did not set the item's category")
	}
	_, err = amend("same", "Savings and investments")
	aeErrorCode(t, err, "VALIDATION_FAILED")
	d, err = amend("family", "Family")
	monthlyCheck(t, err)
	tax := categoryNamed(s, "Tax")
	update := monthlyUpdate(t, s, "2026-11", savings)
	update.CategoryID = &tax
	_, err = s.UpdateMonthlyItem("2026-11", savings, update, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	_, err = s.AcceptMonthlyDraft(d.ID, d.Version, s.MonthlySheet.Version)
	aeErrorCode(t, err, "ITEM_CHANGED")
}

func TestMonthlyProposalKeepsAnItemsOwnCategory(t *testing.T) {
	s := NewState()
	petrol := monthlyAdd(t, s, "2026-11", monthlyRecurring, "Petrol", nil, true, nil)
	transport := categoryNamed(s, "Transport")
	update := monthlyUpdate(t, s, "2026-11", petrol)
	update.CategoryID = &transport
	_, err := s.UpdateMonthlyItem("2026-11", petrol, update, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	in := MonthlyDraftInput{Month: "2026-11", SectionID: monthlyRecurring, Name: "petrol", AmountMinor: monthlyAmount(31352), SourceID: "chat", ExternalID: "petrol-2026-11", SheetVersion: s.MonthlySheet.Version, Categories: &MonthlyDraftCategoryNames{Item: "Fuel"}}
	d, _, err := s.CreateMonthlyDraft(in)
	monthlyCheck(t, err)
	_, err = s.AcceptMonthlyDraft(d.ID, d.Version, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	if s.MonthlySheet.Items[petrol].CategoryID != transport {
		t.Fatal("filling a blank item replaced the owner's category")
	}
	if len(s.MonthlySheet.Categories) != 18 {
		t.Fatal("a category suggested only for an item that kept its own was added")
	}
	in = MonthlyDraftInput{Month: "2026-11", SectionID: monthlyRecurring, Name: "Gym", AmountMinor: monthlyAmount(9000), SourceID: "chat", ExternalID: "gym-2026-11", SheetVersion: s.MonthlySheet.Version, Categories: &MonthlyDraftCategoryNames{Item: "Health"}}
	d, _, err = s.CreateMonthlyDraft(in)
	monthlyCheck(t, err)
	_, err = s.AcceptMonthlyDraft(d.ID, d.Version, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	if item, _ := s.findMonthlyItem("Gym", "out", ""); item.CategoryID != categoryNamed(s, "Health") {
		t.Fatal("a new item did not take the proposed category")
	}
}

func TestMonthlyProposalCanBeEditedAfterItsCategoryIsRemoved(t *testing.T) {
	s := NewState()
	d, _, err := s.CreateMonthlyDraft(categorised(s, "one", "Food and drink", "Food and drink", ""))
	monthlyCheck(t, err)
	_, err = s.RemoveMonthlyCategory("2026-11", categoryFood, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	// The amount alone, then one explanation's category while the other still names the removed one.
	d, err = s.EditMonthlyDraft(d.ID, MonthlyDraftEdit{SectionID: d.SectionID, Name: d.Name, AmountMinor: monthlyAmount(6000)}, d.Version)
	monthlyCheck(t, err)
	if d.Explanations[0].CategoryID != "" || d.Explanations[1].CategoryID != "" {
		t.Fatalf("the removed category stayed on the proposal: %+v", d.Explanations)
	}
	stale := []MonthlyExplanation{{Name: "Hawker", AmountMinor: 1200, CategoryID: categoryFood}}
	_, err = s.EditMonthlyDraft(d.ID, MonthlyDraftEdit{SectionID: d.SectionID, Name: d.Name, AmountMinor: d.AmountMinor, Explanations: stale}, d.Version)
	aeErrorCode(t, err, "VALIDATION_FAILED")
}
