package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"strings"

	"github.com/joho/godotenv"
)

type Config struct {
	Port                  string
	AppBaseURL            string
	DatabaseURL           string
	JWTSecret             []byte
	EncryptionKey         []byte
	DiscogsConsumerKey    string
	DiscogsConsumerSecret string
	DiscogsPersonalToken  string
	DiscogsUserAgent      string
	StaticDir             string
	UploadsDir            string
	SMTPHost              string
	SMTPPort              string
	SMTPUser              string
	SMTPPass              string
	SMTPFromName          string
	SMTPFromEmail         string
}

func LoadConfig() (*Config, error) {
	// Load .env from current dir or parent dir if present
	_ = godotenv.Load(".env")
	_ = godotenv.Load("../.env")

	port := strings.TrimSpace(os.Getenv("PORT"))
	if port == "" {
		port = "8090"
	}

	baseURL := strings.TrimRight(strings.TrimSpace(os.Getenv("APP_BASE_URL")), "/")
	if baseURL == "" {
		baseURL = "http://localhost:" + port
	}

	dbURL := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if dbURL == "" {
		return nil, errors.New("DATABASE_URL is required")
	}

	jwtSecret := strings.TrimSpace(os.Getenv("JWT_SECRET"))
	if len(jwtSecret) < 16 {
		return nil, errors.New("JWT_SECRET must be at least 16 characters")
	}

	encKeyHex := strings.TrimSpace(os.Getenv("ENCRYPTION_KEY"))
	var encKey []byte
	if encKeyHex != "" {
		decoded, err := hex.DecodeString(encKeyHex)
		if err == nil && len(decoded) == 32 {
			encKey = decoded
		}
	}
	if len(encKey) != 32 {
		// Derive deterministic 32-byte key from JWT_SECRET as fallback
		encKey = make([]byte, 32)
		copy(encKey, []byte(jwtSecret))
	}

	ua := strings.TrimSpace(os.Getenv("DISCOGS_USER_AGENT"))
	if ua == "" {
		ua = "VinylVault/1.0 (+https://github.com/layolayo/vinyl-vault)"
	}

	staticDir := strings.TrimSpace(os.Getenv("STATIC_DIR"))
	if staticDir == "" {
		if _, err := os.Stat("./static/index.html"); err == nil {
			staticDir = "./static"
		} else if _, err := os.Stat("../frontend/dist/index.html"); err == nil {
			staticDir = "../frontend/dist"
		}
	}

	uploadsDir := strings.TrimSpace(os.Getenv("UPLOADS_DIR"))
	if uploadsDir == "" {
		uploadsDir = "./uploads"
	}
	_ = os.MkdirAll(uploadsDir, 0750)

	smtpPort := strings.TrimSpace(os.Getenv("SMTP_PORT"))
	if smtpPort == "" {
		smtpPort = "587"
	}
	smtpFromName := strings.TrimSpace(os.Getenv("SMTP_FROM_NAME"))
	if smtpFromName == "" {
		smtpFromName = "VinylVault"
	}
	smtpFromEmail := strings.TrimSpace(os.Getenv("SMTP_FROM_EMAIL"))
	if smtpFromEmail == "" {
		smtpFromEmail = strings.TrimSpace(os.Getenv("SMTP_USER"))
	}

	return &Config{
		Port:                  port,
		AppBaseURL:            baseURL,
		DatabaseURL:           dbURL,
		JWTSecret:             []byte(jwtSecret),
		EncryptionKey:         encKey,
		DiscogsConsumerKey:    strings.TrimSpace(os.Getenv("DISCOGS_CONSUMER_KEY")),
		DiscogsConsumerSecret: strings.TrimSpace(os.Getenv("DISCOGS_CONSUMER_SECRET")),
		DiscogsPersonalToken:  strings.TrimSpace(os.Getenv("DISCOGS_PERSONAL_TOKEN")),
		DiscogsUserAgent:      ua,
		StaticDir:             staticDir,
		UploadsDir:            uploadsDir,
		SMTPHost:              strings.TrimSpace(os.Getenv("SMTP_HOST")),
		SMTPPort:              smtpPort,
		SMTPUser:              strings.TrimSpace(os.Getenv("SMTP_USER")),
		SMTPPass:              strings.TrimSpace(os.Getenv("SMTP_PASS")),
		SMTPFromName:          smtpFromName,
		SMTPFromEmail:         smtpFromEmail,
	}, nil
}

func (c *Config) EncryptString(plaintext string) (string, error) {
	if plaintext == "" {
		return "", nil
	}
	block, err := aes.NewCipher(c.EncryptionKey)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	ciphertext := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(ciphertext), nil
}

func (c *Config) DecryptString(encoded string) (string, error) {
	if encoded == "" {
		return "", nil
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(c.EncryptionKey)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonceSize := gcm.NonceSize()
	if len(data) < nonceSize {
		return "", errors.New("ciphertext too short")
	}
	nonce, ciphertext := data[:nonceSize], data[nonceSize:]
	plaintext, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		return "", err
	}
	return string(plaintext), nil
}
