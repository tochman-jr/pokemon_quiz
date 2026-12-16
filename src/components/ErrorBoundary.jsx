import { Component } from 'react'

/** Shows a way out instead of a blank page when rendering fails. */
export default class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="min-h-screen bg-poke-navy flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="font-nunito font-700 text-white text-lg">Something went wrong.</p>
        <button
          onClick={() => window.location.reload()}
          className="font-bangers text-xl tracking-widest bg-poke-yellow text-poke-navy px-8 py-2 rounded-2xl"
        >
          RELOAD
        </button>
      </div>
    )
  }
}
