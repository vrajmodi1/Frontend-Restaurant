import { Component } from 'react';

const CHUNK_RELOAD_KEY = 'sc_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 30_000;

function isChunkLoadError(error) {
  if (!error) return false;
  const name = String(error.name || '');
  const message = String(error.message || '');
  return (
    name === 'ChunkLoadError' ||
    /failed to fetch dynamically imported module/i.test(message) ||
    /importing a module script failed/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /loading chunk [\d]+ failed/i.test(message)
  );
}

function trySingleAutoReload() {
  try {
    const lastReloadAt = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    const now = Date.now();
    if (now - lastReloadAt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    // If sessionStorage is unavailable/blocked, skip auto-reload to prevent loops.
    return false;
  }
}

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      isChunkError: false,
      reloading: false,
    };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error) {
    if (isChunkLoadError(error)) {
      const triggered = trySingleAutoReload();
      if (triggered) {
        this.setState({ reloading: true });
      }
    }
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.state.reloading) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
          <div className="text-center">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-amber-200 border-t-amber-700" />
            <p className="mt-3 text-sm text-stone-600">Updating Spice Courtyard…</p>
          </div>
        </div>
      );
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
        <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-stone-900">
            {this.state.isChunkError ? 'A new version is available' : 'Something went wrong'}
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            {this.state.isChunkError
              ? 'The page could not load an updated part of the app. Please reload to continue.'
              : 'An unexpected display error occurred. Reloading the page usually resolves this.'}
          </p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-amber-800"
            >
              Reload Page
            </button>
            <a
              href="/"
              className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-50"
            >
              Go to Home
            </a>
          </div>
        </div>
      </div>
    );
  }
}
