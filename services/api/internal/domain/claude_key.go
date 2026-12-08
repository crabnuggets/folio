package domain

import (
	"strings"
	"time"
)

// ClaudeKey is the owner's Claude API key as stored: sealed with a secret the
// database never holds, plus the last four characters for display.
type ClaudeKey struct {
	Sealed  string    `json:"sealed"`
	Last4   string    `json:"last4"`
	AddedAt time.Time `json:"added_at"`
}
type ClaudeKeyInput struct {
	APIKey string `json:"api_key"`
}

// ClaudeKeyStatus is what the owner sees of a saved key. The key itself is never returned.
type ClaudeKeyStatus struct {
	Last4   string    `json:"last4"`
	AddedAt time.Time `json:"added_at"`
}

// ImportStatus says whether this server can import, and whether a key is saved.
type ImportStatus struct {
	Available bool             `json:"available"`
	Key       *ClaudeKeyStatus `json:"key"`
}

// CleanClaudeKey trims a pasted key and rejects text that cannot be one. A key is
// printable ASCII; an invisible character from a paste could not be sent.
func CleanClaudeKey(key string) (string, error) {
	key = strings.TrimSpace(key)
	if !strings.HasPrefix(key, "sk-ant-") || len(key) < 20 || len(key) > 400 || strings.IndexFunc(key, func(r rune) bool { return r < 0x21 || r > 0x7e }) >= 0 {
		return "", Invalid("Paste a Claude API key. It starts with sk-ant-")
	}
	return key, nil
}

// ImportStatus reports the saved key without revealing it.
func (s *State) ImportStatus(available bool) ImportStatus {
	status := ImportStatus{Available: available}
	if s.ClaudeKey != nil {
		status.Key = &ClaudeKeyStatus{Last4: s.ClaudeKey.Last4, AddedAt: s.ClaudeKey.AddedAt}
	}
	return status
}

// SetClaudeKey saves a sealed key, replacing any earlier one. The audit event
// records that a key was saved, never the key or its sealed form.
func (s *State) SetClaudeKey(sealed, last4 string) {
	s.ClaudeKey = &ClaudeKey{Sealed: sealed, Last4: last4, AddedAt: time.Now().UTC()}
	s.Audit("claude_key.saved", "claude_key", "")
}

// RemoveClaudeKey forgets the saved key. Removing when none is saved does nothing.
func (s *State) RemoveClaudeKey() {
	if s.ClaudeKey == nil {
		return
	}
	s.ClaudeKey = nil
	s.Audit("claude_key.removed", "claude_key", "")
}
