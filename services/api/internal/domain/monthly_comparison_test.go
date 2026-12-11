package domain

import (
	"fmt"
	"testing"
	"time"
)

// comparisonHistory enters a card's bill amounts for the months before 2026-07,
// oldest first, ending at 2026-06. A negative amount leaves that month blank.
func comparisonHistory(t *testing.T, s *State, amounts ...Money) string {
	t.Helper()
	var id string
	for i, amount := range amounts {
		month := time.Date(2026, time.Month(7-len(amounts)+i), 1, 0, 0, 0, 0, time.UTC).Format("2006-01")
		entered := monthlyAmount(amount)
		if amount < 0 {
			entered = nil
		}
		if id == "" {
			id = monthlyAdd(t, s, month, monthlyCards, "Card", entered, true, nil)
			continue
		}
		_, err := s.OpenMonthlySheet(month)
		monthlyCheck(t, err)
		comparisonEnter(t, s, month, id, entered)
	}
	_, err := s.OpenMonthlySheet("2026-07")
	monthlyCheck(t, err)
	return id
}

func comparisonEnter(t *testing.T, s *State, month, id string, amount *Money, explanations ...MonthlyExplanation) *MonthlyComparison {
	t.Helper()
	update := monthlyUpdate(t, s, month, id)
	update.AmountMinor, update.Explanations = amount, explanations
	if explanations == nil {
		update.Explanations = []MonthlyExplanation{}
	}
	sheet, err := s.UpdateMonthlyItem(month, id, update, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	for _, section := range sheet.Sections {
		for _, item := range section.Items {
			if item.ID == id {
				return item.Comparison
			}
		}
	}
	t.Fatal("the item is not on the sheet")
	return nil
}

func TestMonthlyComparisonUsesTheRecentAverage(t *testing.T) {
	s := NewState()
	card := comparisonHistory(t, s, 100000, 120000, 140000)
	got := comparisonEnter(t, s, "2026-07", card, monthlyAmount(168000))
	if got == nil || got.AverageMinor != 120000 || got.DifferenceMinor != 48000 || *got.Percent != 40 || got.CategoryID != nil || fmt.Sprint(got.Months) != "[2026-04 2026-05 2026-06]" {
		t.Fatalf("unexpected comparison: %+v", got)
	}
	if got = comparisonEnter(t, s, "2026-07", card, monthlyAmount(78000)); got == nil || got.DifferenceMinor != -42000 || *got.Percent != 35 {
		t.Fatalf("an amount below the recent average was not compared: %+v", got)
	}
	// A blank amount has nothing to compare, and reading never stores anything.
	version := s.MonthlySheet.Version
	if got = comparisonEnter(t, s, "2026-07", card, nil); got != nil {
		t.Fatal("a blank amount was compared")
	}
	if preview, err := s.PreviewMonthlySheet("2026-08"); err != nil || s.MonthlySheet.Version != version+1 || preview.Sections[3].Items[0].Comparison != nil {
		t.Fatal("a preview compared a blank amount or changed the sheet")
	}
}

func TestMonthlyComparisonThresholds(t *testing.T) {
	for _, test := range []struct {
		name    string
		history []Money
		amount  Money
		flagged bool
	}{
		{"exactly 25% and more than 50.00", []Money{40000, 40000, 40000}, 50000, true},
		{"just under 25%", []Money{40000, 40000, 40000}, 49999, false},
		{"exactly 50.00 and more than 25%", []Money{10000, 10000, 10000}, 15000, true},
		{"a small amount that doubles", []Money{400, 400, 400}, 800, false},
		{"two entered months are too few", []Money{-1, 40000, 40000}, 90000, false},
		{"blank months are skipped, not zero", []Money{40000, -1, 40000, -1, 40000}, 40000, false},
		{"an entered zero counts", []Money{0, 0, 30000}, 30000, true},
		{"months older than six are left out", []Money{900000, 40000, -1, -1, 40000, -1, -1}, 40000, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			s := NewState()
			card := comparisonHistory(t, s, test.history...)
			if got := comparisonEnter(t, s, "2026-07", card, monthlyAmount(test.amount)); (got != nil) != test.flagged {
				t.Fatalf("flagged=%v, comparison %+v", test.flagged, got)
			}
		})
	}
}

func TestMonthlyComparisonLeavesOutRemovedMonthsAndHandlesAZeroAverage(t *testing.T) {
	s := NewState()
	card := comparisonHistory(t, s, 40000, 40000, 40000, 900000)
	_, err := s.RemoveMonthlyItem("2026-06", card, true, s.MonthlySheet.Version)
	monthlyCheck(t, err)
	if got := comparisonEnter(t, s, "2026-07", card, monthlyAmount(40000)); got != nil {
		t.Fatalf("a removed month was counted: %+v", got)
	}
	s = NewState()
	card = comparisonHistory(t, s, 0, 0, 0)
	if got := comparisonEnter(t, s, "2026-07", card, monthlyAmount(6000)); got == nil || got.Percent != nil || got.AverageMinor != 0 || got.DifferenceMinor != 6000 {
		t.Fatalf("unexpected comparison with a zero average: %+v", got)
	}
}

func TestMonthlyComparisonNamesTheCategoryBehindTheDifference(t *testing.T) {
	groceries := func(amount Money) MonthlyExplanation {
		return MonthlyExplanation{Name: "Supermarket", AmountMinor: amount, CategoryID: categoryGroceries}
	}
	travel := func(amount Money) MonthlyExplanation {
		return MonthlyExplanation{Name: "Flights", AmountMinor: amount, CategoryID: categoryTravel}
	}
	s := NewState()
	card := comparisonHistory(t, s, 100000, 100000, 100000)
	for _, month := range []string{"2026-04", "2026-05", "2026-06"} {
		comparisonEnter(t, s, month, card, monthlyAmount(100000), groceries(60000), travel(10000))
	}
	// Travel rose by 500.00 of the 600.00 difference.
	got := comparisonEnter(t, s, "2026-07", card, monthlyAmount(160000), groceries(70000), travel(60000))
	if got == nil || got.CategoryID == nil || *got.CategoryID != categoryTravel {
		t.Fatalf("travel was not named: %+v", got)
	}
	// No category covers half of the difference.
	if got = comparisonEnter(t, s, "2026-07", card, monthlyAmount(160000), groceries(85000), travel(35000)); got == nil || got.CategoryID != nil {
		t.Fatalf("a category was named for a spread difference: %+v", got)
	}
	// A lower amount names the category that fell.
	if got = comparisonEnter(t, s, "2026-07", card, monthlyAmount(20000), groceries(5000), travel(10000)); got == nil || got.CategoryID == nil || *got.CategoryID != categoryGroceries {
		t.Fatalf("groceries was not named for a lower amount: %+v", got)
	}
	// Explanations without their own category say nothing about where the money went.
	if got = comparisonEnter(t, s, "2026-07", card, monthlyAmount(160000), MonthlyExplanation{Name: "Flights", AmountMinor: 60000}); got == nil || got.CategoryID != nil {
		t.Fatalf("a category was named for a month that is not categorised: %+v", got)
	}
	// Earlier months that were never explained would make travel look new.
	comparisonEnter(t, s, "2026-05", card, monthlyAmount(100000))
	if got = comparisonEnter(t, s, "2026-07", card, monthlyAmount(160000), groceries(70000), travel(60000)); got == nil || got.CategoryID != nil {
		t.Fatalf("a category was named with too few explained months: %+v", got)
	}
}
