import { createServer, getServerPort, reddit } from '@devvit/web/server';

const endpoint = '/internal/on/menu/new-post';

createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.method !== 'POST' || req.url !== endpoint) {
    res.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
    return;
  }
  try {
    // Devvit dispatches this internal route from the moderator-only menu item.
    const post = await reddit.submitCustomPost({
      title: 'Water-butt Craft',
      entry: 'default',
      textFallback: { text: 'Play this rainwater simulator in the Reddit app or on reddit.com.' },
    });
    res.end(JSON.stringify({ navigateTo: post.url }));
  } catch {
    res.writeHead(502).end(JSON.stringify({ showToast: { text: 'Could not create the game post.', appearance: 'error' } }));
  }
}).listen(getServerPort());
