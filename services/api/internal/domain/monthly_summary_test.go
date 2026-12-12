package domain

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMonthlySummaryAcrossMonths(t *testing.T) {
	s := NewState()
	salary := monthlyAdd(t, s, "2026-10", monthlyIncome, "Salary", monthlyAmount(10000), true, nil)
	card := monthlyAdd(t, s, "2026-10", monthlyCards, "Card", monthlyAmount(5000), false, nil)
	gift := monthlyAdd(t, s, "2026-10", monthlyOther, "Gift", monthlyAmount(0), false, nil)
	gone := monthlyAdd(t, s, "2026-10", monthlyOther, "Mistake", monthlyAmount(999), false, nil)
	_, err := s.RemoveMonthlyItem("2026-10", gone, true, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	shopping := categoryNamed(s, "shopping")
	update := monthlyUpdate(t, s, "2026-10", card)
	update.CategoryID = &shopping
	update.Explanations = []MonthlyExplanation{{Name: "Flight", AmountMinor: 3000, CategoryID: categoryTravel}, {Name: "Hawker", AmountMinor: 1200, CategoryID: categoryFood}, {Name: "Cashback", AmountMinor: -200}}
	_, err = s.UpdateMonthlyItem("2026-10", card, update, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	_, err = s.OpenMonthlySheet("2026-11")
	monthlyCheck(t, err)
	if again := monthlyAdd(t, s, "2026-11", monthlyCards, "Card", monthlyAmount(2000), false, nil); again != card {
		t.Fatal("the card is a different item in the next month")
	}
	_, _, err = s.CreateMonthlyDraft(MonthlyDraftInput{Month: "2026-11", SectionID: monthlyOther, Name: "Dentist", AmountMinor: monthlyAmount(8000), Note: "n", Evidence: "e", SourceID: "test", ExternalID: "one", SheetVersion: s.MonthlySheet.Version})
	monthlyCheck(t, err)
	before, _ := json.Marshal(s)

	got, err := s.SummarizeMonthlySheets(MonthlySummaryInput{From: "2026-10", To: "2026-12", Parts: true})
	monthlyCheck(t, err)
	if after, _ := json.Marshal(s); string(after) != string(before) {
		t.Fatal("the read stored something")
	}
	october, november, december := got.Months[0], got.Months[1], got.Months[2]
	if len(got.Months) != 3 || october.MoneyInMinor != 10000 || october.MoneyOutMinor != 5000 || october.RemainderMinor != 5000 || !october.Opened || october.PendingDrafts != 0 {
		t.Fatalf("october: %+v", october)
	}
	// The pending draft is counted and is in no total. Salary recurs in blank.
	if november.MoneyOutMinor != 2000 || november.MissingCount != 1 || november.PendingDrafts != 1 || !november.Opened {
		t.Fatalf("november: %+v", november)
	}
	if december.Opened || december.MissingCount != 1 || december.MoneyInMinor != 0 {
		t.Fatalf("december: %+v", december)
	}
	if got.Total != (MonthlySummaryTotal{10000, 7000, 3000, 2}) {
		t.Fatalf("total: %+v", got.Total)
	}
	items := map[string]MonthlySummaryItem{}
	for _, item := range got.Items {
		items[item.ID] = item
	}
	// Blank is null, zero is entered, and a month the item is not on has no key.
	if line := items[salary]; len(got.Items) != 3 || got.Items[0].ID != salary || len(line.Amounts) != 3 || *line.Amounts["2026-10"] != 10000 || line.Amounts["2026-11"] != nil || line.TotalMinor != 10000 || line.BlankMonths != 2 || line.Direction != "in" {
		t.Fatalf("salary: %+v %+v", line, got.Items)
	}
	if line := items[gift]; len(line.Amounts) != 1 || *line.Amounts["2026-10"] != 0 || line.BlankMonths != 0 {
		t.Fatalf("gift: %+v", line)
	}
	if line := items[card]; line.TotalMinor != 7000 || *line.CategoryID != shopping || line.SectionID != monthlyCards {
		t.Fatalf("card: %+v", line)
	}
	encoded, _ := json.Marshal(items[salary])
	if !strings.Contains(string(encoded), `"2026-11":null`) || !strings.Contains(string(encoded), `"2026-10":"10000"`) {
		t.Fatalf("blank and entered amounts encode alike: %s", encoded)
	}
	// Every entered amount counts once: explanations under their own category or the
	// card's, the unexplained part and the bill without explanations under the card's.
	byCategory := map[string]MonthlySummaryCategory{}
	var counted Money
	for _, line := range got.ByCategory {
		id := ""
		if line.CategoryID != nil {
			id = *line.CategoryID
		}
		byCategory[line.Direction+id] = line
		counted += line.TotalMinor
	}
	if counted != 17000 || len(got.ByCategory) != 5 || got.ByCategory[0].Direction != "in" || got.ByCategory[1].CategoryID == nil || *got.ByCategory[1].CategoryID != categoryTravel {
		t.Fatalf("by category: %+v", got.ByCategory)
	}
	if line := byCategory["out"+shopping]; line.TotalMinor != 2800 || line.Amounts["2026-10"] != 800 || line.Amounts["2026-11"] != 2000 || line.Name != "Shopping" {
		t.Fatalf("shopping: %+v", line)
	}
	if byCategory["out"+categoryTravel].TotalMinor != 3000 || byCategory["in"].TotalMinor != 10000 || byCategory["in"].Name != "No category" || byCategory["out"].TotalMinor != 0 {
		t.Fatalf("by category: %+v", got.ByCategory)
	}
	kinds := map[string]Money{}
	for _, part := range got.Parts {
		kinds[part.Kind+" "+part.Name] = part.AmountMinor
	}
	if len(got.Parts) != 7 || kinds["explanation Cashback"] != -200 || kinds["unexplained Card"] != 1000 || kinds["item Card"] != 2000 {
		t.Fatalf("parts: %+v", got.Parts)
	}

	travel, err := s.SummarizeMonthlySheets(MonthlySummaryInput{From: "2026-10", To: "2026-12", Category: "travel", Parts: true})
	monthlyCheck(t, err)
	if len(travel.ByCategory) != 1 || travel.ByCategory[0].TotalMinor != 3000 || len(travel.Parts) != 1 || travel.Parts[0].Name != "Flight" || len(travel.Items) != 1 || travel.Items[0].ID != card || travel.Total.MoneyOutMinor != 7000 {
		t.Fatalf("travel: %+v", travel)
	}
	one, err := s.SummarizeMonthlySheets(MonthlySummaryInput{From: "2026-10", To: "2026-10", ItemID: salary})
	monthlyCheck(t, err)
	if len(one.Items) != 1 || len(one.ByCategory) != 1 || one.Parts != nil {
		t.Fatalf("one item: %+v", one)
	}
	for _, in := range []MonthlySummaryInput{{From: "2026-11", To: "2026-10"}, {From: "2026-13", To: "2026-12"}, {From: "2025-01", To: "2027-01"}, {From: "2026-10", To: "2026-10", Category: "No such"}, {From: "2026-10", To: "2026-10", ItemID: "x"}} {
		if _, err := s.SummarizeMonthlySheets(in); err == nil {
			t.Fatalf("accepted %+v", in)
		}
	}
	if two, err := s.MonthlySheetRange("2025-01", "2026-12"); err != nil || len(two) != 24 || two[23].Month != "2026-12" {
		t.Fatalf("two years: %d %v", len(two), err)
	}
}

func TestMonthlySummaryBySection(t *testing.T) {
	s := NewState()
	salary := monthlyAdd(t, s, "2026-01", monthlyIncome, "Salary", monthlyAmount(10000), false, nil)
	gym := monthlyAdd(t, s, "2026-01", monthlyOther, "Gym", monthlyAmount(100), false, nil)
	_, err := s.OpenMonthlySheet("2026-02")
	monthlyCheck(t, err)
	// The same item sits in another section the next month, blank.
	if again := monthlyAdd(t, s, "2026-02", monthlyRecurring, "Gym", nil, false, nil); again != gym {
		t.Fatal("the gym is a different item in the next month")
	}
	monthlyAdd(t, s, "2026-02", monthlyRecurring, "Savings", monthlyAmount(500), false, nil)

	got, err := s.SummarizeMonthlySheets(MonthlySummaryInput{From: "2026-01", To: "2026-02", BySection: true})
	monthlyCheck(t, err)
	rows := map[string]MonthlySummaryItem{}
	for _, item := range got.Items {
		rows[item.ID+item.SectionID] = item
	}
	if len(got.Items) != 4 || len(rows[salary+monthlyIncome].Amounts) != 1 {
		t.Fatalf("rows: %+v", got.Items)
	}
	if was, now := rows[gym+monthlyOther], rows[gym+monthlyRecurring]; len(was.Amounts) != 1 || *was.Amounts["2026-01"] != 100 || was.TotalMinor != 100 || len(now.Amounts) != 1 || now.Amounts["2026-02"] != nil || now.BlankMonths != 1 || now.TotalMinor != 0 {
		t.Fatalf("moved item: %+v %+v", was, now)
	}
	subtotals := map[string]MonthlySummarySection{}
	for _, section := range got.BySection {
		subtotals[section.SectionID] = section
	}
	if len(got.BySection) != len(got.Sections) || subtotals[monthlyOther].Amounts["2026-01"] != 100 || subtotals[monthlyOther].Amounts["2026-02"] != 0 || subtotals[monthlyOther].TotalMinor != 100 || subtotals[monthlyRecurring].TotalMinor != 500 || subtotals[monthlyIncome].TotalMinor != 10000 {
		t.Fatalf("by section: %+v", got.BySection)
	}
	// Without rows by section the item is listed once, in its latest section, and no subtotals are sent.
	plain, err := s.SummarizeMonthlySheets(MonthlySummaryInput{From: "2026-01", To: "2026-02"})
	monthlyCheck(t, err)
	if len(plain.Items) != 3 || plain.BySection != nil {
		t.Fatalf("plain: %+v", plain)
	}
}
