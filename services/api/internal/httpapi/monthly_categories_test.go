package httpapi_test

import (
	"net/http"
	"testing"

	"github.com/crabnuggets/folio/services/api/internal/domain"
)

func TestMonthlyCategoriesOverREST(t *testing.T) {
	h := newHarness(t)
	amount := domain.Money(20000)
	opened := h.request(t, http.MethodPost, monthlyPath+"/open", map[string]any{}, domain.NewID(), "")
	if got := sheetResponse(t, opened).Categories; len(got) != 18 {
		t.Fatalf("a new owner has %d categories", len(got))
	}
	added := h.request(t, http.MethodPost, monthlyPath+"/categories", domain.MonthlyCategoryInput{Name: "Gifts"}, domain.NewID(), opened.headers.Get("ETag"))
	sheet := sheetResponse(t, added)
	var gifts string
	for _, category := range sheet.Categories {
		if category.Name == "Gifts" {
			gifts = category.ID
		}
	}
	if gifts == "" {
		t.Fatal("the new category is not on the sheet")
	}
	assertError(t, h.request(t, http.MethodPost, monthlyPath+"/categories", domain.MonthlyCategoryInput{Name: "gifts"}, domain.NewID(), added.headers.Get("ETag")), 409, "CATEGORY_NAME_EXISTS")
	assertError(t, h.request(t, http.MethodPost, monthlyPath+"/categories", map[string]any{}, domain.NewID(), added.headers.Get("ETag")), 400, "MALFORMED_JSON")
	created := h.request(t, http.MethodPost, monthlyPath+"/items", domain.MonthlyItemInput{SectionID: cardSection, Name: "Synthetic card", AmountMinor: &amount, CategoryID: &gifts}, domain.NewID(), added.headers.Get("ETag"))
	item := firstMonthlyItem(t, sheetResponse(t, created))
	if item.CategoryID == nil || *item.CategoryID != gifts {
		t.Fatal("the added item has no category")
	}
	path := monthlyPath + "/items/" + item.ID
	update := domain.MonthlyItemUpdate{SectionID: cardSection, Name: item.Name, AmountMinor: &amount, Explanations: []domain.MonthlyExplanation{{Name: "Card shop", AmountMinor: 1200, CategoryID: gifts}}}
	saved := h.request(t, http.MethodPut, path, update, domain.NewID(), created.headers.Get("ETag"))
	if item = firstMonthlyItem(t, sheetResponse(t, saved)); *item.CategoryID != gifts || item.Explanations[0].CategoryID != gifts {
		t.Fatal("an update without category_id changed the category")
	}
	renamed := h.request(t, http.MethodPut, monthlyPath+"/categories/"+gifts, domain.MonthlyCategoryInput{Name: "Presents"}, domain.NewID(), saved.headers.Get("ETag"))
	sheetResponse(t, renamed)
	none := ""
	update.CategoryID, update.Explanations = &none, nil
	cleared := h.request(t, http.MethodPut, path, update, domain.NewID(), renamed.headers.Get("ETag"))
	if item = firstMonthlyItem(t, sheetResponse(t, cleared)); item.CategoryID != nil || item.Explanations[0].CategoryID != gifts {
		t.Fatal("an empty category_id did not clear only the item's category")
	}
	removed := h.request(t, http.MethodPost, monthlyPath+"/categories/"+gifts+"/remove", map[string]any{}, domain.NewID(), cleared.headers.Get("ETag"))
	sheet = sheetResponse(t, removed)
	if item = firstMonthlyItem(t, sheet); len(sheet.Categories) != 18 || item.Explanations[0].CategoryID != "" || sheet.MoneyOutMinor != amount {
		t.Fatal("removing the category did not clear it from the explanation")
	}
	assertError(t, h.request(t, http.MethodPost, monthlyPath+"/categories/"+gifts+"/remove", map[string]any{}, domain.NewID(), removed.headers.Get("ETag")), 404, "NOT_FOUND")
	expect(t, h.request(t, http.MethodGet, "/api/v1/exports", nil, "", ""), 200, "Export")
}
