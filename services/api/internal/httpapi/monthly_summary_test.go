package httpapi_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/crabnuggets/folio/services/api/internal/domain"
)

func TestMonthlySummaryOverREST(t *testing.T) {
	h := newHarness(t)
	amount, repeat := domain.Money(120000), true
	opened := h.request(t, http.MethodPost, "/api/v1/monthly-sheets/2026-03/open", map[string]any{}, domain.NewID(), "")
	h.request(t, http.MethodPost, "/api/v1/monthly-sheets/2026-03/items", domain.MonthlyItemInput{SectionID: cardSection, Name: "Synthetic card", AmountMinor: &amount, RepeatMonthly: &repeat}, domain.NewID(), opened.headers.Get("ETag"))

	response := h.request(t, http.MethodGet, "/api/v1/monthly-summary?from=2026-01&to=2026-12", nil, "", "")
	if response.status != 200 {
		t.Fatalf("status %d: %s", response.status, response.body)
	}
	assertSchema(t, "MonthlySummary", response.body)
	var got domain.MonthlySummary
	if err := json.Unmarshal(response.body, &got); err != nil {
		t.Fatal(err)
	}
	// The card recurs, blank, into the nine months after March, and the read opens none of them.
	if len(got.Months) != 12 || got.Total.MoneyOutMinor != amount || got.Total.MissingCount != 9 || got.Months[3].Opened || len(got.Items) != 1 || len(got.Items[0].Amounts) != 10 || got.Items[0].SectionID != cardSection {
		t.Fatalf("summary: %+v", got)
	}
	for _, section := range got.BySection {
		if section.SectionID == cardSection && (section.TotalMinor != amount || len(section.Amounts) != 12) {
			t.Fatalf("card subtotals: %+v", section)
		}
	}
	if april := h.request(t, http.MethodGet, "/api/v1/monthly-sheets/2026-04", nil, "", ""); len(sheetResponse(t, april).Sections[3].Items) != 0 {
		t.Fatal("reading the year opened April")
	}
	assertError(t, h.request(t, http.MethodGet, "/api/v1/monthly-summary?from=2026-01", nil, "", ""), 422, "VALIDATION_FAILED")
	assertError(t, h.request(t, http.MethodGet, "/api/v1/monthly-summary?from=2025-01&to=2027-01", nil, "", ""), 422, "VALIDATION_FAILED")
}
