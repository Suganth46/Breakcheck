import { app } from './app.js';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

app.listen(port, (error) => {
  if (error) {
    console.error('Could not start BreakCheck:', error.message);
    process.exitCode = 1;
    return;
  }

  console.log(`BreakCheck listening on port ${port}`);
});
