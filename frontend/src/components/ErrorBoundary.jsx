import { Component } from 'react';
import i18next from 'i18next';
import { Button } from '@/components/ui/button';

// One error while drawing, or a part of the app that could not be downloaded (offline, files of an older version gone
// after an update), used to leave an empty page: without a boundary React removes the whole tree (analysis 6, F4-02).
// Now only what is inside gives way to a sentence and a button. `side` = a panel next to the page: the message keeps to
// the corner; `at` = the address: going elsewhere tries again.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev) {
    if (this.state.failed && prev.at !== this.props.at) this.setState({ failed: false });
  }

  render() {
    const { side, children } = this.props;
    if (!this.state.failed) return children;
    return (
      <div
        role="alert"
        data-testid="part-failed"
        className={`flex items-center gap-4 p-4 ${side ? 'fixed bottom-4 right-4 ml-4 z-40 rounded-lg border bg-card shadow-lg' : 'flex-col justify-center min-h-screen kb-page'}`}
      >
        {i18next.t('common:misc.partFailed')}
        <Button className="kb-tap" onClick={() => window.location.reload()}>{i18next.t('common:misc.reload')}</Button>
      </div>
    );
  }
}
