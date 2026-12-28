import { Component, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface WebGLErrorBoundaryProps {
  children: ReactNode;
  onRetry?: () => void;
}

interface WebGLErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Isolates Three.js / WebGL rendering crashes so the 2D scrolling tablature
 * and multitrack audio player remain 100% operational.
 */
export class WebGLErrorBoundary extends Component<
  WebGLErrorBoundaryProps,
  WebGLErrorBoundaryState
> {
  public override state: WebGLErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): WebGLErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'WebGL 3D view encountered an error.',
    };
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onRetry?.();
  };

  public override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#141518] px-6 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/30">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="max-w-sm space-y-1">
            <h2 className="text-sm font-semibold text-white">3D Fretboard Unavailable</h2>
            <p className="text-xs text-neutral-400">
              {this.state.errorMessage} You can keep practicing with the 2D tablature and audio
              above.
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#1d2026] px-3 py-1.5 text-xs font-medium text-neutral-100 transition hover:bg-[#262a33]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry 3D View</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
