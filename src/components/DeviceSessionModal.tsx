import { useState } from 'react';
import { Monitor, Plus, Smartphone, Trash2, Tv, X } from 'lucide-react';
import type { DeviceSession, NetworkProfile } from '../shared/types';

interface DeviceSessionModalProps {
  accountName: string;
  onAccountNameChange: (name: string) => void;
  devices: DeviceSession[];
  onAddDevice: (name: string, platform: DeviceSession['platform']) => void;
  onRemoveDevice: (id: string) => void;
  networkProfile: NetworkProfile;
  onNetworkProfileChange: (profile: NetworkProfile) => void;
  onClose: () => void;
}

export function DeviceSessionModal({
  accountName,
  onAccountNameChange,
  devices,
  onAddDevice,
  onRemoveDevice,
  networkProfile,
  onNetworkProfileChange,
  onClose,
}: DeviceSessionModalProps) {
  const [newName, setNewName] = useState('');
  const [newPlatform, setNewPlatform] = useState<DeviceSession['platform']>('Android TV');
  const [draftAccount, setDraftAccount] = useState(accountName);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newName.trim();
    if (!cleaned) return;
    onAddDevice(cleaned, newPlatform);
    setNewName('');
  };

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (draftAccount.trim()) onAccountNameChange(draftAccount.trim());
  };

  const platformIcon = (platform: DeviceSession['platform']) => {
    if (platform === 'Android TV' || platform === 'TV Box') return <Tv className="w-4 h-4 text-sky-300" />;
    if (platform === 'Điện thoại') return <Smartphone className="w-4 h-4 text-sky-300" />;
    return <Monitor className="w-4 h-4 text-sky-300" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-label="Quản lý tài khoản và nhiều thiết bị"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[#0e1726] border border-slate-700/80 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">Đăng nhập & Quản lý nhiều thiết bị</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Phiên stateless đồng bộ nhẹ, giữ mượt khi nhiều TV Box mở song song.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Đóng quản lý thiết bị"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          <form onSubmit={handleSaveAccount} className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[200px]">
              <label htmlFor="ht-account-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                Tài khoản gia đình
              </label>
              <input
                id="ht-account-input"
                type="text"
                value={draftAccount}
                onChange={(e) => setDraftAccount(e.target.value)}
                placeholder="Nhập tên tài khoản"
                className="w-full rounded-lg bg-[#08101c] border border-slate-700 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              Lưu tên
            </button>
          </form>

          <div>
            <div className="text-xs font-medium text-slate-300 mb-2">
              Chế độ đường truyền mặc định cho thiết bị này
            </div>
            <div className="flex flex-wrap gap-2">
              {([
                { id: 'weak', label: 'Wi-Fi yếu (Buffer sâu, chống giật)' },
                { id: 'auto', label: 'Tự động cân bằng' },
                { id: 'hd', label: 'Ưu tiên HD (Mạng mạnh)' },
              ] as const).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNetworkProfileChange(item.id)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    networkProfile === item.id
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-medium text-slate-300">
                Thiết bị đang liên kết ({devices.length})
              </span>
            </div>
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden">
              {devices.map((dev) => (
                <div
                  key={dev.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 bg-[#0a1220]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {platformIcon(dev.platform)}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {dev.name}
                        {dev.isCurrent && (
                          <span className="ml-2 text-[11px] font-medium text-sky-300">
                            · Thiết bị hiện tại
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400">
                        {dev.platform} · Đồng bộ {new Date(dev.lastActiveAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </div>
                  {!dev.isCurrent && (
                    <button
                      type="button"
                      onClick={() => onRemoveDevice(dev.id)}
                      className="rounded-lg p-2 text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors cursor-pointer"
                      aria-label={`Đăng xuất ${dev.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handleAdd} className="pt-2 border-t border-slate-800 flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[180px]">
              <label htmlFor="ht-device-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                Thêm thiết bị mới
              </label>
              <input
                id="ht-device-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ví dụ: TV Box phòng khách"
                className="w-full rounded-lg bg-[#08101c] border border-slate-700 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>
            <div>
              <label htmlFor="ht-device-platform" className="block text-xs font-medium text-slate-300 mb-1.5">
                Loại
              </label>
              <select
                id="ht-device-platform"
                value={newPlatform}
                onChange={(e) => setNewPlatform(e.target.value as DeviceSession['platform'])}
                className="rounded-lg bg-[#08101c] border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              >
                <option value="Android TV">Android TV</option>
                <option value="TV Box">TV Box</option>
                <option value="Điện thoại">Điện thoại</option>
                <option value="Trình duyệt">Trình duyệt</option>
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Liên kết
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
