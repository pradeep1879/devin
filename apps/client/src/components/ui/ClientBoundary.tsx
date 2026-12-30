import { Component, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { Brand } from "./index";

export class ClientBoundary extends Component<{ children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="splash">
        <Brand />
        <h2 role="alert">The workspace couldn’t be displayed.</h2>
        <p>Reload to reconnect. Unsent drafts may be lost.</p>
        <div className="row">
          <a className="btn" href="/">
            Go to projects
          </a>
          <button
            className="btn primary"
            onClick={() => window.location.reload()}
          >
            <RotateCcw />
            Reload
          </button>
        </div>
      </div>
    );
  }
}
