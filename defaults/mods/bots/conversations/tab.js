// The card's Conversations tab (stream A2): registered by card/tabs.js; the
// screen itself is view.js (`render(bot, ctx)`, as bots.md §11.6 says).
import { init, render, tick } from "./view.js";

export default {
  id: "conversations",
  title: "Conversations",
  order: 20,
  init,
  tick,
  render,
};
