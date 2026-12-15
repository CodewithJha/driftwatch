import { Component, type ReactNode } from "react";
import { Sentry } from "../sentry";
import { Button, EmptyState } from "./ui";

type State = { error: unknown; eventId?: string };

/** Scopes a failing query to the list so the filters stay usable (UI 5.7). */
export class ListBoundary extends Component<{ children: ReactNode; what?: string }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  override componentDidCatch(error: unknown): void {
    const eventId = Sentry.captureException(error);
    this.setState({ eventId });
  }

  override render() {
    if (this.state.error === null) return this.props.children;
    return (
      <div role="alert">
        <EmptyState
          glyph={this.props.what ? "plug" : "log"}
          title={`Couldn't load ${this.props.what ?? "the log"}.`}
          body={
            <>
              <p>
                {this.props.what
                  ? "The rest of the page still works. Try again in a moment."
                  : "The filters still work. Try again, or change a filter."}
              </p>
              {this.state.eventId ? <small>Event {this.state.eventId}</small> : null}
            </>
          }
          actions={
            <Button variant="primary" onClick={() => this.setState({ error: null })}>
              Try again
            </Button>
          }
        />
      </div>
    );
  }
}
