// src/renderer/components/ErrorBoundary.tsx
//
// Keeps one broken screen from blanking the whole window. Pages show a short
// message with "Try again"; overlays (drawers, dialogs) close themselves and
// say so in a notification.
import { Component, ErrorInfo, ReactNode } from 'react';
import { Button, Group, Text } from '@mantine/core';
import { notifyError } from '../lib/app-context';

interface Props {
  children: ReactNode;
  /** For overlays: render nothing on error and report it in a notification. */
  quiet?: boolean;
  /** Called after an error in quiet mode (e.g. to close the overlay) and on "Try again". */
  onReset?: () => void;
  /** When this changes (e.g. a different player is opened), the error is forgotten. */
  resetKey?: string;
}

export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
    if (this.props.quiet) {
      notifyError(error, 'That panel hit a problem and was closed');
      this.props.onReset?.();
    }
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  reset = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.quiet) return null;
    return (
      <div className="panel" style={{ padding: 24, maxWidth: 640 }}>
        <Text className="display" fw={650} size="lg">
          This screen hit a problem
        </Text>
        <Text size="sm" c="dimmed" mt={6}>
          Your data is safe. Try again, or open another screen from the menu.
        </Text>
        <Text size="xs" c="red.3" mt="sm" style={{ fontFamily: 'var(--mantine-font-family-monospace)', whiteSpace: 'pre-wrap' }}>
          {error.message}
        </Text>
        <Group mt="md">
          <Button onClick={this.reset}>Try again</Button>
        </Group>
      </div>
    );
  }
}
