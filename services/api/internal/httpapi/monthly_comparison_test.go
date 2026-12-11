package httpapi_test

import (
	"net/http"
	"testing"

	"github.com/crabnuggets/folio/services/api/internal/domain"
)

func TestMonthlyComparisonOverREST(t *testing.T) {
	h := newHarness(t)
	usual, higher := domain.Money(100000), domain.Money(140000)
	month := func(m string) string { return "/api/v1/monthly-sheets/2026-" + m }
	repeat := true
	response := h.request(t, http.MethodPost, month("03")+"/open", map[string]any{}, domain.NewID(), "")
	response = h.request(t, http.MethodPost, month("03")+"/items", domain.MonthlyItemInput{SectionID: cardSection, Name: "Synthetic card", AmountMinor: &usual, RepeatMonthly: &repeat}, domain.NewID(), response.headers.Get("ETag"))
	item := firstMonthlyItem(t, sheetResponse(t, response))
	enter := func(m string, amount domain.Money) domain.MonthlyItem {
		opened := h.request(t, http.MethodPost, month(m)+"/open", map[string]any{}, domain.NewID(), "")
		update := domain.MonthlyItemUpdate{SectionID: cardSection, Name: item.Name, AmountMinor: &amount, RepeatMonthly: true}
		response = h.request(t, http.MethodPut, month(m)+"/items/"+item.ID, update, domain.NewID(), opened.headers.Get("ETag"))
		return firstMonthlyItem(t, sheetResponse(t, response))
	}
	if enter("04", usual).Comparison != nil || enter("05", usual).Comparison != nil {
		t.Fatal("an amount was compared with fewer than three earlier months")
	}
	got := enter("06", higher).Comparison
	if got == nil || got.AverageMinor != usual || got.DifferenceMinor != 40000 || *got.Percent != 40 || len(got.Months) != 3 || got.CategoryID != nil {
		t.Fatalf("unexpected comparison: %+v", got)
	}
	read := sheetResponse(t, h.request(t, http.MethodGet, month("06"), nil, "", ""))
	if firstMonthlyItem(t, read).Comparison == nil {
		t.Fatal("reading the month lost the comparison")
	}
}
