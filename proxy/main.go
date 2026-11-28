// SPDX-License-Identifier: GPL-2.0-or-later
// Only forwards network frames. No guest execution, image upload or disk storage.
package main

import (
	"context"
	"crypto/subtle"
	"errors"
	"golang.org/x/net/websocket"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"strconv"
	"syscall"
	"time"
)

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}
func authorized(r *http.Request, token, origin string) bool {
	return r.Header.Get("Origin") == origin && subtle.ConstantTimeCompare([]byte(r.URL.Query().Get("token")), []byte(token)) == 1
}
func main() {
	token := os.Getenv("PROXY_TOKEN")
	if len(token) < 32 {
		log.Fatal("PROXY_TOKEN must contain at least 32 characters")
	}
	origin := env("SITE_ORIGIN", "https://arch.jeremytw.qzz.io")
	capacity, err := strconv.Atoi(env("MAX_SESSIONS", "4"))
	if err != nil || capacity < 1 {
		log.Fatal("invalid MAX_SESSIONS")
	}
	slots := make(chan struct{}, capacity)
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200); _, _ = w.Write([]byte("ok")) })
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if !authorized(r, token, origin) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			http.Error(w, "capacity reached", http.StatusServiceUnavailable)
			return
		}
		websocket.Handler(func(ws *websocket.Conn) {
			ws.PayloadType = websocket.BinaryFrame
			ws.MaxPayloadBytes = 1 << 20
			ctx, cancel := context.WithCancel(r.Context())
			defer cancel()
			defer ws.Close()
			listener, err := net.Listen("tcp4", "127.0.0.1:0")
			if err != nil {
				log.Print("cannot open network bridge")
				return
			}
			defer listener.Close()
			_ = listener.(*net.TCPListener).SetDeadline(time.Now().Add(15 * time.Second))
			// One network-only process per connection, so DHCP/MAC state and goroutines are isolated and reclaimed.
			cmd := exec.CommandContext(ctx, env("C2W_NET", "/usr/local/bin/c2w-net"), listener.Addr().String())
			cmd.Stdout = io.Discard
			cmd.Stderr = io.Discard
			if err = cmd.Start(); err != nil {
				log.Print("cannot start network stack")
				return
			}
			defer func() { cancel(); _ = cmd.Wait() }()
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			defer conn.Close()
			done := make(chan struct{}, 2)
			go func() { _, _ = io.Copy(conn, ws); done <- struct{}{} }()
			go func() { _, _ = io.Copy(ws, conn); done <- struct{}{} }()
			<-done
		}).ServeHTTP(w, r)
	})
	server := &http.Server{Addr: env("LISTEN_ADDR", ":8080"), Handler: mux, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()
	log.Print("network relay listening")
	if err = server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
