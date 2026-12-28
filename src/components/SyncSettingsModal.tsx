import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  HelpCircle,
  Loader2,
  RefreshCw,
  Server,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type { SaveState, SyncConfig, SyncProviderType, SyncResult } from '../types/models';

export interface SyncSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  syncConfig: SyncConfig;
  saveState: SaveState;
  saveDetail?: string;
  onSaveConfig: (nextConfig: SyncConfig) => Promise<void>;
  onTestConnection: (config: SyncConfig) => Promise<{ ok: boolean; message: string }>;
  onSyncNow: (overrideConfig?: SyncConfig) => Promise<SyncResult | null>;
  onReplaceLocalFromCloud?: (overrideConfig?: SyncConfig) => Promise<SyncResult | null>;
  onExportVaultJson: () => Promise<string>;
  onImportVaultJson: (rawJson: string) => Promise<{ importedPages: number; conflicts: number }>;
}

export const SyncSettingsModal: React.FC<SyncSettingsModalProps> = ({
  isOpen,
  onClose,
  syncConfig,
  saveState,
  saveDetail,
  onSaveConfig,
  onTestConnection,
  onSyncNow,
  onReplaceLocalFromCloud,
  onExportVaultJson,
  onImportVaultJson,
}) => {
  const [draft, setDraft] = useState<SyncConfig>(syncConfig);
  const [showToken, setShowToken] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [busyAction, setBusyAction] = useState<'save' | 'test' | 'sync' | 'backup' | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(syncConfig);
      setFeedback(null);
    }
    // Yalnızca modal açıldığında form ve geri bildirim sıfırlanır; syncConfig güncellemeleri feedback'i silmemelidir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setDraft((prev) => ({
      ...prev,
      gistId: prev.gistId || syncConfig.gistId,
      lastSyncedAt: syncConfig.lastSyncedAt,
      lastSyncedRevision: syncConfig.lastSyncedRevision,
      lastSyncedHashes: syncConfig.lastSyncedHashes,
      lastEtag: syncConfig.lastEtag,
    }));
  }, [isOpen, syncConfig]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const setProvider = (provider: SyncProviderType) => {
    setDraft((prev) => ({ ...prev, provider }));
    setFeedback(null);
  };

  const handleSave = async () => {
    setBusyAction('save');
    setFeedback(null);
    try {
      await onSaveConfig(draft);
      setFeedback({ ok: true, message: 'Eşitleme ayarları cihazda kaydedildi.' });
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Ayarlar kaydedilemedi.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTest = async () => {
    setBusyAction('test');
    setFeedback(null);
    try {
      const result = await onTestConnection(draft);
      setFeedback(result);
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Bağlantı testi başarısız oldu.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncNow = async () => {
    setBusyAction('sync');
    setFeedback(null);
    try {
      await onSaveConfig(draft);
      const res = await onSyncNow(draft);
      if (res) {
        setFeedback({
          ok: true,
          message: `Eşitleme tamamlandı: ${res.pushed} gönderildi, ${res.pulled} alındı, ${res.conflicts.length} çakışma.`,
        });
      }
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Eşitleme sırasında hata oluştu.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleReplaceFromCloud = async () => {
    if (!onReplaceLocalFromCloud) return;
    const confirmed = window.confirm(
      'Cihazdaki tüm eski notlar ve çakışma kopyaları silinip buluttaki güncel notlar indirilecek. Devam edilsin mi?'
    );
    if (!confirmed) return;

    setBusyAction('sync');
    setFeedback(null);
    try {
      await onSaveConfig(draft);
      const res = await onReplaceLocalFromCloud(draft);
      if (res) {
        setFeedback({
          ok: true,
          message: `Cihaz sıfırlandı ve buluttaki ${res.pulled} güncel not indirildi.`,
        });
      }
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Buluttan sıfırlama sırasında hata oluştu.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportJson = async () => {
    setBusyAction('backup');
    setFeedback(null);
    try {
      const jsonText = await onExportVaultJson();
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = `defterim-yedek-${dateStr}.json`;

      if (window.AndroidBridge?.saveExportedFile) {
        window.AndroidBridge.saveExportedFile(filename, 'application/json', jsonText);
      } else {
        const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      }
      setFeedback({ ok: true, message: `${filename} yedeği dışa aktarıldı.` });
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'JSON yedeği oluşturulamadı.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportJsonFile = async (file: File | undefined) => {
    if (!file) return;
    setBusyAction('backup');
    setFeedback(null);
    try {
      const rawJson = await file.text();
      const summary = await onImportVaultJson(rawJson);
      setFeedback({
        ok: true,
        message: `Yedek içe aktarıldı: ${summary.importedPages} sayfa işlendi (${summary.conflicts} çakışma).`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Geçersiz JSON yedek dosyası.',
      });
    } finally {
      setBusyAction(null);
      if (jsonInputRef.current) {
        jsonInputRef.current.value = '';
      }
    }
  };

  const isBusy = busyAction !== null || saveState === 'syncing';

  const providerOptions: {
    id: SyncProviderType;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'none',
      title: 'Yalnızca Yerel (Kapalı)',
      subtitle: 'Notlar yalnızca bu cihazda IndexedDB içinde saklanır.',
      icon: <HardDrive size={17} />,
    },
    {
      id: 'github-gist',
      title: 'GitHub Gizli Gist (Ücretsiz)',
      subtitle: 'Ücretsiz kişisel GitHub hesabınızdaki gizli bir Gist üzerinden şifreli HTTPS eşitleme.',
      icon: <Cloud size={17} />,
    },
    {
      id: 'http-sync',
      title: 'Özel HTTP Eşitleme Sunucusu',
      subtitle: 'Kendi barındırdığınız veya yerel ağdaki REST eşitleme uç noktası.',
      icon: <Server size={17} />,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ücretsiz Bulut Eşitleme ve Yedekleme"
      data-testid="sync-settings-modal"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 70,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        style={{
          width: 'min(580px, 96vw)',
          maxHeight: '90vh',
          overflowY: 'auto',
          backgroundColor: 'var(--bg-elevated)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-lg)',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '16px' }}>
            <Cloud size={20} style={{ color: 'var(--accent-color)' }} />
            <span>Bulut Eşitleme ve Yedekleme</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            style={{
              border: 'none',
              background: 'transparent',
              padding: '4px',
              color: 'var(--text-muted)',
              display: 'inline-flex',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Sağlayıcı Seçimi */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-muted)' }}>
            Eşitleme Altyapısı Seçin
          </div>
          {providerOptions.map((opt) => {
            const active = draft.provider === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`sync-provider-${opt.id}`}
                onClick={() => setProvider(opt.id)}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  border: active
                    ? '1.5px solid var(--accent-color)'
                    : '1px solid var(--border-subtle)',
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                }}
              >
                <span style={{ color: active ? 'var(--accent-color)' : 'var(--text-muted)', marginTop: '2px' }}>
                  {opt.icon}
                </span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span style={{ fontWeight: 600, fontSize: '13.5px' }}>{opt.title}</span>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{opt.subtitle}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* GitHub Gizli Gist Ayarları + Adım Adım Kılavuz */}
        {draft.provider === 'github-gist' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              padding: '12px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--blockquote-bg)',
                borderLeft: '3px solid var(--accent-color)',
                fontSize: '12px',
                lineHeight: 1.5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, marginBottom: '4px' }}>
                <HelpCircle size={14} />
                <span>Ücretsiz GitHub Gizli Gist Kurulum Adımları</span>
              </div>
              <ol style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                <li>
                  Ücretsiz bir GitHub hesabıyla{' '}
                  <a
                    href="https://github.com/settings/tokens/new?scopes=gist&description=Defterim%20Not%20Esitleme"
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--accent-color)', fontWeight: 600 }}
                  >
                    Jeton Oluşturma Sayfasını <ExternalLink size={11} style={{ display: 'inline' }} />
                  </a>{' '}
                  açın.
                </li>
                <li>
                  Yalnızca <strong>gist</strong> kutucuğunu işaretleyip jetonu üretin ve aşağıya yapıştırın.
                </li>
                <li>
                  İlk cihazda <strong>Gist Kimliği</strong> alanını boş bırakın; ilk eşitlemede gizli bir Gist
                  otomatik oluşturulacaktır. Diğer cihazlarınıza aynı Gist Kimliğini girmeniz yeterlidir.
                </li>
              </ol>
              <div style={{ marginTop: '6px', color: 'var(--text-muted)' }}>
                Güvenlik notu: Erişim jetonunuz yalnızca bu cihazda yerel olarak tutulur; bulut kasasına asla yazılmaz.
              </div>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
              <span>GitHub Kişisel Erişim Jetonu (PAT — gist izinli)</span>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  type={showToken ? 'text' : 'password'}
                  data-testid="github-token-input"
                  value={draft.githubToken || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, githubToken: e.target.value }))}
                  placeholder="ghp_..."
                  style={{
                    flex: 1,
                    height: '36px',
                    padding: '0 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'var(--bg-elevated)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '13px',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowToken((s) => !s)}
                  aria-label={showToken ? 'Jetonu gizle' : 'Jetonu göster'}
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'var(--bg-elevated)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
              <span>Gizli Gist Kimliği (İlk eşitlemede boş bırakabilirsiniz)</span>
              <input
                type="text"
                data-testid="github-gist-id-input"
                value={draft.gistId || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, gistId: e.target.value.trim() }))}
                placeholder="Örn. a1b2c3d4e5f6..."
                style={{
                  height: '36px',
                  padding: '0 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-elevated)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '13px',
                }}
              />
            </label>
          </div>
        )}

        {/* Özel HTTP Sunucusu Ayarları */}
        {draft.provider === 'http-sync' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              padding: '12px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
              <span>HTTP Eşitleme Sunucu Adresi</span>
              <input
                type="url"
                data-testid="http-endpoint-input"
                value={draft.httpEndpoint || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, httpEndpoint: e.target.value.trim() }))}
                placeholder="http://127.0.0.1:8787/vault"
                style={{
                  height: '36px',
                  padding: '0 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-elevated)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '13px',
                }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
              <span>Yetkilendirme Jetonu (İsteğe bağlı)</span>
              <input
                type={showToken ? 'text' : 'password'}
                data-testid="http-token-input"
                value={draft.httpAuthToken || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, httpAuthToken: e.target.value }))}
                placeholder="Bearer jetonu"
                style={{
                  height: '36px',
                  padding: '0 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-elevated)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '13px',
                }}
              />
            </label>
          </div>
        )}

        {/* Otomatik Eşitleme Aralığı */}
        {draft.provider !== 'none' && (
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', fontSize: '13px' }}>
            <span style={{ fontWeight: 600 }}>Otomatik Eşitleme Sıklığı</span>
            <select
              value={draft.autoSyncIntervalMs}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, autoSyncIntervalMs: Number(e.target.value) }))
              }
              style={{
                height: '34px',
                padding: '0 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-elevated)',
                fontSize: '13px',
              }}
            >
              <option value={30000}>30 saniyede bir</option>
              <option value={60000}>1 dakikada bir</option>
              <option value={300000}>5 dakikada bir</option>
              <option value={0}>Yalnızca elle</option>
            </select>
          </label>
        )}

        {/* Canlı İlerleme Çubuğu */}
        {(busyAction === 'sync' || saveState === 'syncing') && (
          <div
            data-testid="sync-modal-progress"
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'rgba(29, 78, 216, 0.10)',
              color: 'var(--status-info)',
              fontSize: '12.5px',
              fontWeight: 600,
            }}
          >
            <Loader2 size={15} className="defterim-spin" />
            <span>{saveDetail || 'Bulutla eşitleniyor...'}</span>
          </div>
        )}

        {/* Geri Bildirim Kutusu */}
        {feedback && (
          <div
            data-testid="sync-modal-feedback"
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: feedback.ok
                ? 'rgba(21, 128, 61, 0.12)'
                : 'rgba(185, 28, 28, 0.12)',
              color: feedback.ok ? 'var(--status-success)' : 'var(--status-danger)',
              fontSize: '12.5px',
              fontWeight: 600,
            }}
          >
            {feedback.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Eylem Düğmeleri */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'flex-end' }}>
          {draft.provider !== 'none' && (
            <>
              <button
                type="button"
                data-testid="test-sync-connection-button"
                disabled={isBusy}
                onClick={handleTest}
                style={{
                  height: '36px',
                  padding: '0 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  fontSize: '13px',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {busyAction === 'test' && <Loader2 size={14} className="defterim-spin" />}
                <span>Bağlantıyı Test Et</span>
              </button>

              <button
                type="button"
                data-testid="modal-sync-now-button"
                disabled={isBusy}
                onClick={handleSyncNow}
                style={{
                  height: '36px',
                  padding: '0 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  backgroundColor: 'var(--accent-color)',
                  color: 'var(--accent-contrast)',
                  fontSize: '13px',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <RefreshCw size={14} className={busyAction === 'sync' ? 'defterim-spin' : undefined} />
                <span>Şimdi Eşitle</span>
              </button>

              {onReplaceLocalFromCloud && (
                <button
                  type="button"
                  data-testid="modal-replace-from-cloud-button"
                  disabled={isBusy}
                  onClick={handleReplaceFromCloud}
                  style={{
                    height: '36px',
                    padding: '0 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--status-danger)',
                    backgroundColor: 'transparent',
                    color: 'var(--status-danger)',
                    fontSize: '13px',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <span>Buluttan Sıfırla (Eskileri Sil)</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            data-testid="save-sync-config-button"
            disabled={isBusy}
            onClick={handleSave}
            style={{
              height: '36px',
              padding: '0 14px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--accent-color)',
              backgroundColor: draft.provider === 'none' ? 'var(--accent-color)' : 'transparent',
              color: draft.provider === 'none' ? 'var(--accent-contrast)' : 'var(--accent-color)',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            Ayarları Kaydet
          </button>
        </div>

        {/* .json Tam Yedek Dışa / İçe Aktarma */}
        <div
          style={{
            paddingTop: '12px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Tüm not defterlerini, bölümleri ve temayı tek dosya olarak yedekleyin:
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              data-testid="export-json-button"
              disabled={isBusy}
              onClick={handleExportJson}
              style={{
                height: '34px',
                padding: '0 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                fontSize: '12.5px',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Download size={14} />
              <span>.json Yedek İndir</span>
            </button>

            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => handleImportJsonFile(e.target.files?.[0])}
            />
            <button
              type="button"
              data-testid="import-json-button"
              disabled={isBusy}
              onClick={() => jsonInputRef.current?.click()}
              style={{
                height: '34px',
                padding: '0 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                fontSize: '12.5px',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Upload size={14} />
              <span>.json Yedek Yükle</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
