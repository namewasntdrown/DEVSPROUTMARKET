import { setupTelegramMiniApp } from "../lib/telegram.mjs";

try {
  const result = await setupTelegramMiniApp();

  console.log("Telegram bot configured successfully.");
  console.log(`Bot: ${result.bot.firstName}${result.bot.username ? ` (@${result.bot.username})` : ""}`);
  console.log(`Mini App URL: ${result.miniAppUrl}`);
  if (result.mainMiniAppLink) {
    console.log(`Main Mini App Link: ${result.mainMiniAppLink}`);
  }
  console.log(`Menu Button URL: ${result.menuButtonUrl}`);
  console.log(`Menu Button: ${result.menuButtonText}`);
  if (result.webhookConfigured) {
    console.log(`Webhook: ${result.webhookUrl}`);
  } else {
    console.log("Webhook was not configured. Set TELEGRAM_SET_WEBHOOK=true to enable it.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Failed to configure Telegram bot");
  process.exitCode = 1;
}
