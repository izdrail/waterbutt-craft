# Water-butt Craft PWA - static build of assets/game (offline-capable:
# self-hosted three.js, service worker, manifest). Deploy target for Coolify.
FROM nginx:alpine
COPY assets/game/ /usr/share/nginx/html/
EXPOSE 80
