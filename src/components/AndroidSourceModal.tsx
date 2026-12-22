import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2, X } from 'lucide-react';
import type { AndroidProjectResponse } from '../shared/types';

interface AndroidSourceModalProps {
  onClose: () => void;
}

export function AndroidSourceModal({ onClose }: AndroidSourceModalProps) {
  const [project, setProject] = useState<AndroidProjectResponse | null>(null);
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/android-source')
      .then((res) => res.json())
      .then((data: AndroidProjectResponse) => {
        if (!active) return;
        setProject(data);
        const defaultFile =
          data.files.find((f) => f.path.endsWith('EasportScraper.kt')) ??
          data.files[0];
        if (defaultFile) setSelectedPath(defaultFile.path);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentFile = project?.files.find((f) => f.path === selectedPath);

  const handleCopy = async () => {
    if (!currentFile) return;
    try {
      await navigator.clipboard.writeText(currentFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      role="dialog"
      aria-label="Mã nguồn Android Kotlin ExoPlayer"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl h-[86vh] rounded-2xl bg-[#0d1524] border border-slate-700/80 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white">Mã nguồn Android Studio — HT Sports (Kotlin + ExoPlayer)</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              vn.htsports.tv · minSdk 21 · Đã tích hợp logo HT Sports.webp và lọc bỏ Vua Sân Cỏ TV
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <a
              href="/api/android-source/zip"
              download="HT-Sports-Android-Kotlin.zip"
              className="inline-flex items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Tải ZIP Android Studio
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Đóng trình xem mã nguồn"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          <aside className="md:w-72 border-b md:border-b-0 md:border-r border-slate-800 overflow-y-auto bg-[#08101c] p-3 space-y-1 max-h-48 md:max-h-none">
            {loading && <p className="text-xs text-slate-400 p-2">Đang tải danh sách tệp…</p>}
            {project?.files.map((file) => {
              const fileName = file.path.split('/').pop() ?? file.path;
              const isSelected = file.path === selectedPath;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full text-left rounded-lg px-3 py-2 flex items-center gap-2 text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-sky-600/25 text-sky-200 border border-sky-500/40'
                      : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  <span className="truncate font-medium">{fileName}</span>
                </button>
              );
            })}
          </aside>

          <section className="flex-1 min-w-0 flex flex-col bg-[#060b14]">
            {currentFile && (
              <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-3 bg-[#0a1220]">
                <span className="font-mono text-xs text-slate-300 truncate">{currentFile.path}</span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Đã sao chép' : 'Sao chép'}
                </button>
              </div>
            )}
            <pre className="flex-1 overflow-auto p-4 text-[12.5px] leading-relaxed font-mono text-slate-200 select-text">
              <code>{currentFile?.content ?? (loading ? '' : 'Không tìm thấy tệp mã nguồn.')}</code>
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
}
