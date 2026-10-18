IMAGE ?= izdrail/waterbutt-craft:latest

test:
	node --test test/*.test.mjs

image:
	docker build -t $(IMAGE) .

up: image
	docker run --rm -d --name waterbutt-craft -p 3000:80 $(IMAGE)

down:
	docker rm -f waterbutt-craft || true
