import ReactDOM from "react-dom/client";
import "../styles/tokens.css";
import "../styles/base.css";
import { Game } from "./Game";
import { readGame } from "./gameFile";

const root = document.getElementById("root")!;
try {
  const game = readGame((window as { ALL_FLOORS_GAME?: unknown }).ALL_FLOORS_GAME);
  ReactDOM.createRoot(root).render(<Game game={game} />);
} catch (cause) {
  root.textContent = cause instanceof Error ? cause.message : "The game can't be opened.";
}
