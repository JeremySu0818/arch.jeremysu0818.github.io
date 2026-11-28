FROM golang:1.26-bookworm AS build
RUN git clone https://github.com/ktock/container2wasm /c2w && cd /c2w && git checkout 3f0f9be4d5ee201ea1a12f9700e6e3ef52c8b345
WORKDIR /c2w
RUN CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /out/c2w-net ./cmd/c2w-net
WORKDIR /proxy
COPY proxy/go.mod proxy/go.sum ./
RUN go mod download
COPY proxy/*.go ./
RUN go test ./... && CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /out/arch-relay .
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/ /usr/local/bin/
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/arch-relay"]
