import { Component, type ReactNode } from 'react';
import { getAppState, saveBackupFile } from './store';
import { downloadFile } from './ui';

/**
 * Страховка от белого экрана: если экран упал, показываем объяснение и даём сохранить копию данных,
 * вместо того чтобы оставить пользователя с пустой страницей и единственным выходом — очисткой браузера.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean; saved: boolean }> {
  state = { failed: false, saved: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidMount() {
    // Переход на другой экран — новая попытка: сломаться мог только один турнир.
    window.addEventListener('hashchange', this.retry);
  }

  componentWillUnmount() {
    window.removeEventListener('hashchange', this.retry);
  }

  retry = () => {
    if (this.state.failed) this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    const hasData = getAppState().tournaments.length > 0;
    return (
      <div className="page">
        <div className="notice warn" role="alert">
          <strong>Что-то пошло не так</strong>
          <p>
            Этот экран не удалось показать. Ваши турниры не удалены. Сохраните копию в файл на всякий случай и
            попробуйте открыть приложение заново.
          </p>
          <div className="notice-actions">
            {hasData && (
              <button
                type="button"
                className="btn small primary"
                onClick={() => {
                  saveBackupFile(downloadFile);
                  this.setState({ saved: true });
                }}
              >
                Сохранить копию в файл
              </button>
            )}
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                if (location.hash && location.hash !== '#/') location.hash = '#/';
                else location.reload();
              }}
            >
              На главную
            </button>
          </div>
          {this.state.saved && <p className="hint">Копия сохранена в загрузки.</p>}
        </div>
      </div>
    );
  }
}
