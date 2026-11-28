package main

import (
	"net/http/httptest"
	"testing"
)

func TestAuthorization(t *testing.T) {
	token := "01234567890123456789012345678901"
	origin := "https://arch.jeremytw.qzz.io"
	for _, tc := range []struct {
		query, source string
		want          bool
	}{{token, origin, true}, {"wrong", origin, false}, {token, "https://other.invalid", false}, {"", "", false}} {
		r := httptest.NewRequest("GET", "/?token="+tc.query, nil)
		r.Header.Set("Origin", tc.source)
		if got := authorized(r, token, origin); got != tc.want {
			t.Fatalf("authorization=%v expected=%v", got, tc.want)
		}
	}
}
