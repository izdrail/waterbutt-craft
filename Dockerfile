# Water-butt Craft PWA - static build of assets/game (offline-capable:
# self-hosted three.js, service worker, manifest). Deploy target for Coolify.
FROM nginx:alpine
COPY assets/game/ /usr/share/nginx/html/
COPY nginx-waterbutt.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
