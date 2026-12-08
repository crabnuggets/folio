package config

import (
	"encoding/base64"
	"errors"
	"net/url"
	"os"
	"strconv"
	"strings"

	"github.com/crabnuggets/folio/services/api/internal/auth"
	"github.com/crabnuggets/folio/services/api/internal/domain"
)

type Config struct {
	Address     string
	DatabaseURL string
	OwnerID     string
	WebDistDir  string
	Auth        auth.Config
	BrowserAuth auth.BrowserConfig
	MCPOrigin   string
	MCPClientID string
	// ClaudeKeySecret seals the owner's Claude API key. Empty turns the import off.
	ClaudeKeySecret []byte
}

// Load reads configuration from process environment variables, returning FromEnv errors.
func Load() (Config, error) { return FromEnv(os.Getenv) }

// FromEnv reads named environment variables through get, defaulting to development,
// port 8080, and JWT authentication. It validates owner, database URL, port, and
// authentication settings without connecting to dependencies. Invalid configuration
// returns an error, including auth.New errors; production requires verified DB TLS.
func FromEnv(get func(string) string) (Config, error) {
	env := get("APP_ENV")
	if env == "" {
		env = "development"
	}
	if env != "development" && env != "test" && env != "production" {
		return Config{}, errors.New("APP_ENV must be development, test or production")
	}
	owner := strings.ToLower(get("OWNER_ID"))
	if !domain.ValidID(owner) {
		return Config{}, errors.New("OWNER_ID must be a UUID")
	}
	databaseURL := get("DATABASE_URL")
	u, err := url.Parse(databaseURL)
	if err != nil || u.Host == "" || (u.Scheme != "postgres" && u.Scheme != "postgresql") {
		return Config{}, errors.New("DATABASE_URL must be an absolute PostgreSQL URL")
	}
	if env == "production" && u.Query().Get("sslmode") != "verify-full" {
		return Config{}, errors.New("production DATABASE_URL requires sslmode=verify-full")
	}
	port := get("PORT")
	if port == "" {
		port = "8080"
	}
	number, err := strconv.Atoi(port)
	if err != nil || number < 1 || number > 65535 {
		return Config{}, errors.New("PORT must be between 1 and 65535")
	}
	mode := get("AUTH_MODE")
	if mode == "" {
		mode = "jwt"
	}
	a := auth.Config{Mode: mode, Environment: env, OwnerID: owner, DevToken: get("DEV_AUTH_TOKEN"), Issuer: get("JWT_ISSUER"), Audience: get("JWT_AUDIENCE"), JWKSURL: get("JWT_JWKS_URL")}
	if _, err := auth.New(a); err != nil {
		return Config{}, err
	}
	webDistDir := get("WEB_DIST_DIR")
	if strings.TrimSpace(webDistDir) == "" {
		webDistDir = ""
	}
	if strings.ContainsRune(webDistDir, '\x00') {
		return Config{}, errors.New("WEB_DIST_DIR must be a valid filesystem path")
	}
	browser := auth.BrowserConfig{DevelopmentKey: env == "development" && mode == "dev"}
	if key := get("SUPABASE_PUBLISHABLE_KEY"); key != "" {
		if mode != "jwt" || !strings.HasPrefix(key, "sb_publishable_") || strings.ContainsAny(key, " \t\r\n") {
			return Config{}, errors.New("SUPABASE_PUBLISHABLE_KEY requires JWT mode and a Supabase publishable key")
		}
		issuer, _ := url.Parse(a.Issuer)
		if strings.TrimRight(issuer.Path, "/") != "/auth/v1" {
			return Config{}, errors.New("Google sign-in requires a Supabase JWT_ISSUER ending in /auth/v1")
		}
		browser.SupabaseURL = issuer.Scheme + "://" + issuer.Host
		browser.PublishableKey = key
	}
	if webDistDir != "" && mode == "jwt" && browser.PublishableKey == "" {
		return Config{}, errors.New("SUPABASE_PUBLISHABLE_KEY is required when serving the web app in JWT mode")
	}
	mcpOrigin, mcpClient := get("MCP_PUBLIC_ORIGIN"), strings.ToLower(get("MCP_CLIENT_ID"))
	if mcpOrigin != "" || mcpClient != "" {
		origin, err := url.Parse(mcpOrigin)
		if err != nil || origin.Scheme != "https" || origin.Host == "" || origin.Path != "" || origin.RawQuery != "" || origin.ForceQuery || origin.Fragment != "" || origin.User != nil {
			return Config{}, errors.New("MCP_PUBLIC_ORIGIN must be a canonical HTTPS origin without a trailing slash")
		}
		if mode != "jwt" || !domain.ValidID(mcpClient) || browser.SupabaseURL == "" {
			return Config{}, errors.New("MCP requires Supabase browser auth and a registered MCP_CLIENT_ID UUID")
		}
		browser.MCPClientID = mcpClient
	}
	var secret []byte
	if raw := get("CLAUDE_KEY_SECRET"); raw != "" {
		secret, err = base64.StdEncoding.DecodeString(raw)
		if err != nil || len(secret) != 32 {
			return Config{}, errors.New("CLAUDE_KEY_SECRET must be 32 random bytes in base64")
		}
	}
	return Config{Address: ":" + port, DatabaseURL: databaseURL, OwnerID: owner, WebDistDir: webDistDir, Auth: a, BrowserAuth: browser, MCPOrigin: mcpOrigin, MCPClientID: mcpClient, ClaudeKeySecret: secret}, nil
}
