package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"fmt"
	"html"
	"log"
	"net"
	"net/smtp"
	"strings"
	"time"
)

func (a *App) mailConfigured() bool {
	return a.cfg.SMTPHost != "" && a.cfg.SMTPUser != "" && a.cfg.SMTPPass != ""
}

func hashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func (a *App) createEmailToken(ctx context.Context, userID, purpose, targetEmail string, ttl time.Duration) (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	raw := hex.EncodeToString(b)
	h := hashToken(raw)

	_, _ = a.db.Exec(ctx, `DELETE FROM email_tokens WHERE expires_at < NOW()`)
	_, _ = a.db.Exec(ctx, `DELETE FROM email_tokens WHERE user_id = $1 AND purpose = $2`, userID, purpose)
	_, err := a.db.Exec(ctx, `
		INSERT INTO email_tokens (token_hash, user_id, purpose, target_email, expires_at)
		VALUES ($1, $2, $3, $4, $5)
	`, h, userID, purpose, targetEmail, time.Now().Add(ttl))
	if err != nil {
		return "", err
	}
	return raw, nil
}

func (a *App) sendEmail(toEmail, subject, textBody, htmlBody string) error {
	if !a.mailConfigured() {
		return errors.New("SMTP mail service is not configured")
	}
	host := a.cfg.SMTPHost
	port := a.cfg.SMTPPort
	addr := net.JoinHostPort(host, port)

	boundary := "vv-boundary-" + randomNonce()
	fromHeader := fmt.Sprintf("%s <%s>", a.cfg.SMTPFromName, a.cfg.SMTPFromEmail)

	var sb strings.Builder
	sb.WriteString("From: " + fromHeader + "\r\n")
	sb.WriteString("To: " + toEmail + "\r\n")
	sb.WriteString("Subject: " + subject + "\r\n")
	sb.WriteString("Date: " + time.Now().UTC().Format(time.RFC1123Z) + "\r\n")
	sb.WriteString("MIME-Version: 1.0\r\n")
	sb.WriteString("Content-Type: multipart/alternative; boundary=\"" + boundary + "\"\r\n\r\n")

	sb.WriteString("--" + boundary + "\r\n")
	sb.WriteString("Content-Type: text/plain; charset=\"UTF-8\"\r\n\r\n")
	sb.WriteString(textBody + "\r\n\r\n")

	sb.WriteString("--" + boundary + "\r\n")
	sb.WriteString("Content-Type: text/html; charset=\"UTF-8\"\r\n\r\n")
	sb.WriteString(htmlBody + "\r\n\r\n")
	sb.WriteString("--" + boundary + "--\r\n")

	dialer := &net.Dialer{Timeout: 12 * time.Second}
	conn, err := dialer.Dial("tcp", addr)
	if err != nil {
		return fmt.Errorf("smtp dial: %w", err)
	}
	client, err := smtp.NewClient(conn, host)
	if err != nil {
		conn.Close()
		return fmt.Errorf("smtp client: %w", err)
	}
	defer client.Close()

	if ok, _ := client.Extension("STARTTLS"); ok {
		tlsCfg := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
		if err := client.StartTLS(tlsCfg); err != nil {
			return fmt.Errorf("smtp starttls: %w", err)
		}
	}

	auth := smtp.PlainAuth("", a.cfg.SMTPUser, a.cfg.SMTPPass, host)
	if err := client.Auth(auth); err != nil {
		return fmt.Errorf("smtp auth: %w", err)
	}
	if err := client.Mail(a.cfg.SMTPFromEmail); err != nil {
		return fmt.Errorf("smtp mail from: %w", err)
	}
	if err := client.Rcpt(toEmail); err != nil {
		return fmt.Errorf("smtp rcpt to: %w", err)
	}
	w, err := client.Data()
	if err != nil {
		return fmt.Errorf("smtp data: %w", err)
	}
	if _, err := w.Write([]byte(sb.String())); err != nil {
		return fmt.Errorf("smtp write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("smtp close data: %w", err)
	}
	_ = client.Quit()
	return nil
}

func renderBrandedEmail(heading, intro, ctaLabel, ctaURL, footer string) string {
	return fmt.Sprintf(`<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#0c0d10;color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#14161c;border:1px solid #262a36;border-radius:16px;padding:28px;">
    <div style="font-size:20px;font-weight:800;color:#f59e0b;margin-bottom:14px;">VinylVault</div>
    <h2 style="margin:0 0 12px;font-size:18px;color:#f3f4f6;">%s</h2>
    <p style="margin:0 0 20px;color:#9ca3af;font-size:15px;line-height:1.55;">%s</p>
    <a href="%s" style="display:inline-block;background:#f59e0b;color:#0c0d10;font-weight:700;text-decoration:none;padding:12px 20px;border-radius:10px;font-size:14px;">%s</a>
    <p style="margin:22px 0 0;color:#6b7280;font-size:12px;line-height:1.5;">%s</p>
  </div>
</body>
</html>`,
		html.EscapeString(heading),
		html.EscapeString(intro),
		html.EscapeString(ctaURL),
		html.EscapeString(ctaLabel),
		html.EscapeString(footer),
	)
}

func (a *App) sendWelcomeEmailAsync(userID, toEmail, username string) {
	if !a.mailConfigured() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		tok, err := a.createEmailToken(ctx, userID, "email_verify", toEmail, 24*time.Hour)
		if err != nil {
			log.Printf("Welcome email token error: %v", err)
			return
		}
		verifyURL := a.cfg.AppBaseURL + "/api/auth/verify-email?token=" + tok
		text := fmt.Sprintf("Hi %s,\n\nWelcome to VinylVault! Please confirm your email address by visiting:\n%s\n\nThis link expires in 24 hours.\n", username, verifyURL)
		htmlBody := renderBrandedEmail(
			"Welcome to VinylVault, "+username+"!",
			"Your account is ready. Tap the button below to confirm your email address.",
			"Confirm Email Address",
			verifyURL,
			"This link expires in 24 hours. If you didn't create a VinylVault account, you can safely ignore this email.",
		)
		if err := a.sendEmail(toEmail, "Welcome to VinylVault — Confirm Your Email", text, htmlBody); err != nil {
			log.Printf("Welcome email send failed to %s: %v", toEmail, err)
		}
	}()
}
