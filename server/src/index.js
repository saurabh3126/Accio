import 'dotenv/config';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 3001);
const { server, closeAll } = createApp({ startSimulator: true });

server.listen(PORT, () => {
  console.log(`Krikbuzz Live server running on http://localhost:${PORT}`);
  console.log(`WebSocket hub listening at ws://localhost:${PORT}/ws?matchId=demo`);
});

process.on('SIGINT', () => {
  closeAll();
  process.exit(0);
});
