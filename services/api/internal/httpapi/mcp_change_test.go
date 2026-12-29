package httpapi_test

import (
	"reflect"
	"strings"
	"testing"
)

// checkDraftChanges corrects, splits, merges and drops proposals over MCP, in a
// month where nothing else is proposed. refuse returns why a call was refused.
func checkDraftChanges(t *testing.T, call func(string, map[string]any) map[string]any, refuse func(map[string]any) string, recurringItem, enteredItem string) {
	t.Helper()
	const month, tool = "2027-05", "change_pending_monthly_drafts"
	version := call("read_monthly_sheet", map[string]any{"month": month})["version"]
	pending := func() []any {
		return call("list_pending_monthly_drafts", map[string]any{"month": month})["items"].([]any)
	}
	change := func(parts map[string]any) map[string]any {
		args := map[string]any{"month": month, "sheet_version": version}
		for key, value := range parts {
			args[key] = value
		}
		return args
	}
	list := func(items ...map[string]any) []map[string]any { return items }
	document := map[string]any{"month": month, "section_id": cardSection, "name": "Change card", "amount_minor": "5000", "note": "May", "evidence": "Page 1", "source_id": "test:change", "external_id": "may", "sheet_version": version, "explanations": list(
		map[string]any{"name": "Grocer", "amount_minor": "3000", "category": "Groceries"},
		map[string]any{"name": "Kite shop", "amount_minor": "1500", "category": "Kites"},
		map[string]any{"name": "Kite shop", "amount_minor": "500", "category": "Groceries"},
	)}
	card := call("create_monthly_item_draft", document)["draft"].(map[string]any)
	id := card["id"].(string)
	kites := card["new_categories"].([]any)[0].(map[string]any)["id"]

	// Fields left out keep their value, the breakdown and its categories included.
	renamed := call(tool, change(map[string]any{"revise": list(map[string]any{"draft_id": id, "version": 1, "name": "Renamed card"})}))["changes"].([]any)[0].(map[string]any)
	draft := renamed["draft"].(map[string]any)
	if renamed["outcome"] != "revised" || draft["id"] != id || draft["name"] != "Renamed card" || draft["amount_minor"] != "5000" || draft["note"] != "May" || draft["evidence"] != "Page 1" || !reflect.DeepEqual(draft["explanations"], card["explanations"]) || !reflect.DeepEqual(draft["new_categories"], card["new_categories"]) {
		t.Fatalf("a rename changed something else: %v", renamed)
	}

	// All of a call is saved, or none.
	shrink := map[string]any{"draft_id": id, "version": 2, "amount_minor": "3000", "explanations": list(map[string]any{"name": "Grocer", "amount_minor": "3000"})}
	kite := map[string]any{"from_draft_id": id, "section_id": cardSection, "name": "Kites", "amount_minor": "2000", "note": "Split out", "explanations": list(map[string]any{"name": "Kite shop", "amount_minor": "1500"}, map[string]any{"name": "kite  shop", "amount_minor": "500"})}
	tooSmall := map[string]any{}
	for key, value := range kite {
		tooSmall[key] = value
	}
	tooSmall["amount_minor"] = "1"
	recurring := call("propose_recurring_item_change", map[string]any{"month": month, "item_id": recurringItem, "section_id": "00000000-0000-4000-8000-000000000003", "repeat_monthly": false, "note": "Stop", "sheet_version": version})["draft"].(map[string]any)
	stale := change(map[string]any{"revise": list(shrink)})
	stale["sheet_version"] = 1
	for name, args := range map[string]map[string]any{
		"one bad part":          change(map[string]any{"revise": list(shrink), "split": list(tooSmall)}),
		"an old version":        change(map[string]any{"revise": list(map[string]any{"draft_id": id, "version": 1, "name": "Late"})}),
		"an old sheet":          stale,
		"the same one twice":    change(map[string]any{"revise": list(shrink), "withdraw": list(map[string]any{"draft_id": id, "version": 3})}),
		"another month":         {"month": "2027-06", "sheet_version": version, "withdraw": list(map[string]any{"draft_id": id, "version": 2})},
		"recurring item change": change(map[string]any{"revise": list(shrink), "withdraw": list(map[string]any{"draft_id": recurring["id"], "version": 1})}),
		"split without source":  change(map[string]any{"withdraw": list(map[string]any{"draft_id": id, "version": 2}), "split": list(map[string]any{"from_draft_id": recurring["id"], "section_id": cardSection, "name": "New", "amount_minor": "1", "note": ""})}),
		"nothing to change":     change(map[string]any{"split": list(kite)}),
	} {
		refuse(args)
		if now := pending(); len(now) != 2 {
			t.Fatalf("%s was partly saved: %v", name, now)
		}
	}
	for _, item := range pending() {
		if p := item.(map[string]any); p["id"] == id && !reflect.DeepEqual(p, draft) {
			t.Fatalf("a refused change was saved: %v", p)
		}
	}

	// Split, then send the same call again, as a client does after a lost response.
	split := change(map[string]any{"revise": list(shrink), "split": list(kite)})
	first := call(tool, split)
	if again := call(tool, split); !reflect.DeepEqual(first, again) || len(pending()) != 3 {
		t.Fatalf("a retry was applied again: %v", again)
	}
	changes := first["changes"].([]any)
	rest, part := changes[0].(map[string]any)["draft"].(map[string]any), changes[1].(map[string]any)["draft"].(map[string]any)
	if rest["amount_minor"] != "3000" || len(rest["explanations"].([]any)) != 1 || rest["new_categories"] != nil || changes[1].(map[string]any)["outcome"] != "created" || part["external_id"] != "may #2" || part["evidence"] != "Page 1" || part["state"] != "pending" {
		t.Fatalf("split: %v", first)
	}
	// Each charge keeps its own category, also when another has the same name.
	charges := part["explanations"].([]any)
	if suggested := part["new_categories"].([]any)[0].(map[string]any); suggested["name"] != "Kites" || suggested["id"] == kites || charges[0].(map[string]any)["category_id"] != suggested["id"] || charges[1].(map[string]any)["category_id"] != rest["explanations"].([]any)[0].(map[string]any)["category_id"] {
		t.Fatalf("split category: %v", part)
	}

	// Merge: one proposal takes the other's amount. An empty list removes the breakdown.
	merged := call(tool, change(map[string]any{"revise": list(map[string]any{"draft_id": id, "version": 3, "amount_minor": "5000", "explanations": []any{}}), "withdraw": list(map[string]any{"draft_id": part["id"], "version": 1})}))["changes"].([]any)
	if whole, dropped := merged[0].(map[string]any)["draft"].(map[string]any), merged[1].(map[string]any); whole["amount_minor"] != "5000" || len(whole["explanations"].([]any)) != 0 || dropped["outcome"] != "withdrawn" || dropped["draft"].(map[string]any)["state"] != "rejected" || len(pending()) != 2 {
		t.Fatalf("merge: %v", merged)
	}
	call(tool, change(map[string]any{"withdraw": list(map[string]any{"draft_id": id, "version": 4})}))
	if reason := refuse(change(map[string]any{"revise": list(map[string]any{"draft_id": id, "version": 5, "name": "Back"})})); !strings.Contains(reason, "already been reviewed") {
		t.Fatalf("a withdrawn proposal: %s", reason)
	}
	// Reading the same document again finds the withdrawn proposal instead of making another.
	if again := call("create_monthly_item_draft", document); again["outcome"] != "already_proposed" || again["draft"].(map[string]any)["state"] != "rejected" {
		t.Fatalf("a withdrawn document was proposed again: %v", again)
	}
	// An amendment stays one, and a part can become an amendment.
	amendment := call("propose_monthly_item_amendment", map[string]any{"month": "2026-11", "item_id": enteredItem, "amount_minor": "1300", "note": "", "evidence": "Page 2", "source_id": "test:change", "external_id": "amend", "sheet_version": version})["draft"].(map[string]any)
	amend := func(parts map[string]any) map[string]any {
		parts["month"], parts["sheet_version"] = "2026-11", version
		return parts
	}
	refuse(amend(map[string]any{"revise": list(map[string]any{"draft_id": amendment["id"], "version": 1, "name": "Other"})}))
	revised := call(tool, amend(map[string]any{
		"revise": list(map[string]any{"draft_id": amendment["id"], "version": 1, "amount_minor": "1400"}),
		"split":  list(map[string]any{"from_draft_id": amendment["id"], "item_id": enteredItem, "amount_minor": "1500", "note": ""}),
	}))["changes"].([]any)
	for i, amount := range []string{"1400", "1500"} {
		d := revised[i].(map[string]any)["draft"].(map[string]any)
		if base, _ := d["amendment"].(map[string]any); d["amount_minor"] != amount || base["item_id"] != enteredItem || base["base_amount_minor"] != "1250" || d["name"] != "MCP card" {
			t.Fatalf("amendment: %v", d)
		}
	}
	if sheet := call("read_monthly_sheet", map[string]any{"month": month}); sheet["version"] != version || sheet["money_out_minor"] != "0" {
		t.Fatalf("changing proposals changed the sheet: %v", sheet)
	}
}
