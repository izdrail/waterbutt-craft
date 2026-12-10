import { requestExpandedMode } from '@devvit/web/client';

document.querySelector('#play').addEventListener('click', (event) => {
  const status = document.querySelector('#status');
  status.textContent = '';
  try {
    requestExpandedMode(event, 'game');
  } catch {
    status.textContent = 'Could not open the game. Try again from the Reddit post.';
  }
});
