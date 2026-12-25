import { useEffect, useState, useSyncExternalStore } from 'react';
import { btnPrimaryStyle, btnStyle, inputStyle } from './ui';
import { getBluetoothApi } from '../lib/bluetoothPrint';
import {
  connectAuthorizedPrinter,
  disconnectPrinter,
  getPrinterSnapshot,
  openPrinterChooser,
  refreshAuthorizedDevices,
  sendTspl,
  setCustomPrinterUuid,
  startPrinterSession,
  subscribePrinter,
} from '../lib/printerSession';

interface Props {
  tsp: string;
  onClose: () => void;
}

export default function PrintModal({ tsp, onClose }: Props) {
  const printer = useSyncExternalStore(subscribePrinter, getPrinterSnapshot);
  const [sending, setSending] = useState(false);
  const {
    unavailable, phase, autoConnecting, connected, deviceName, serviceInfo, connectedDeviceId,
    error, status, progress, customUuid, adapterAvailable, authorized, refreshing, lastDeviceName,
  } = printer;
  const canListDevices = !!getBluetoothApi()?.getDevices;
  const connecting = phase === 'connecting';
  // 后台自动重连不阻塞用户：已授权设备的「连接」与底部按钮仍可点击，点击后立即改为用户连接
  const userConnecting = connecting && !autoConnecting;
  const busy = userConnecting || phase === 'printing' || sending;
  const percent = progress && progress.total > 0 ? Math.round((progress.sent / progress.total) * 100) : 0;

  useEffect(() => {
    startPrinterSession();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handlePrint = async () => {
    if (busy || !connected) return;
    setSending(true);
    try {
      await sendTspl(tsp);
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(16,24,40,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
      <div role="dialog" aria-modal="true" aria-label="蓝牙打印标签"
        style={{ background: '#fff', borderRadius: 12, width: 540, maxWidth: '92vw', maxHeight: '84vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e4e7ec', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 700 }}>蓝牙打印标签</span>
          <button style={btnStyle} onClick={onClose}>关闭</button>
        </div>

        <div style={{ padding: 16, overflow: 'auto', flex: 1 }}>
          {unavailable ? (
            <div style={{ fontSize: 12, color: '#475467', lineHeight: 1.7 }}>
              <div style={{ padding: '10px 12px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, color: '#9a3412', marginBottom: 12 }}>
                {unavailable}
              </div>
              <div style={{ fontWeight: 600, color: '#1d2939', marginBottom: 4 }}>使用条件</div>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                <li>浏览器：桌面版 Chrome / Edge（macOS、Windows、Linux）或 Android Chrome；Safari、Firefox 及 iOS 浏览器不支持 Web Bluetooth</li>
                <li>访问方式：HTTPS 或 localhost（当前页面需为安全上下文）</li>
                <li>打印机：支持 BLE 串口透传的 TSPL 标签打印机；仅支持经典蓝牙 SPP 的机型无法通过网页连接</li>
              </ul>
            </div>
          ) : (
            <>
              <div style={{ fontSize: 12, color: '#667085', lineHeight: 1.7 }}>
                将当前标签的 TSPL 指令（含变量预览值）通过蓝牙发送到打印机。
                首次连接需要在浏览器弹窗中选择设备；连接会保持到断开或刷新页面，下次打开自动恢复上次连接的打印机。
                若无法连接，请在高级选项中填写打印机的服务 UUID 后重新选择。
              </div>

              <div style={{ marginTop: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#344054' }}>已授权设备</span>
                  <button type="button" disabled={refreshing || busy || !!unavailable} onClick={() => void refreshAuthorizedDevices()}
                    style={{ ...btnStyle, padding: '2px 8px', fontSize: 11 }}>
                    {refreshing ? '刷新中…' : '刷新列表'}
                  </button>
                </div>
                {authorized.length === 0 ? (
                  <div style={{ fontSize: 11, color: '#98a2b3', lineHeight: 1.6 }}>
                    {canListDevices
                      ? '暂无已授权设备。首次使用请点击下方「选择蓝牙打印机」在浏览器弹窗中发现并授权新设备；Web Bluetooth 无法在页面内扫描未授权的周边设备。'
                      : '当前浏览器不支持读取已授权设备列表（navigator.bluetooth.getDevices），只能在浏览器弹窗中选择设备；可在 chrome://flags 启用 Web Bluetooth 新权限后端（#enable-web-bluetooth-new-permissions-backend）后重试。'}
                    {lastDeviceName && !connected && !connecting && ` 上次连接的打印机：${lastDeviceName}。`}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {authorized.map((item) => {
                      const isCurrent = connected && connectedDeviceId === item.id;
                      return (
                        <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 10px', border: '1px solid #e4e7ec', borderRadius: 6 }}>
                          <span style={{ fontSize: 12, color: '#1d2939', wordBreak: 'break-all' }}>{item.name}</span>
                          <button type="button" disabled={busy || isCurrent} onClick={() => connectAuthorizedPrinter(item.device)}
                            style={{ ...btnStyle, padding: '3px 10px', fontSize: 12 }}>
                            {isCurrent ? '已连接' : '连接'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {adapterAvailable === false && (
                <div role="alert" style={{ marginTop: 12, padding: '10px 12px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, color: '#9a3412', fontSize: 12, lineHeight: 1.6 }}>
                  系统蓝牙不可用：请确认电脑/手机蓝牙已开启，并允许浏览器使用蓝牙（macOS：系统设置 → 隐私与安全性 → 蓝牙）。开启后重新点击「选择蓝牙打印机」。
                </div>
              )}

              {connected && (
                <div style={{ marginTop: 12, padding: '10px 12px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>已连接：{deviceName}</div>
                  <div style={{ fontSize: 11, color: '#667085', marginTop: 2, wordBreak: 'break-all' }}>{serviceInfo}</div>
                </div>
              )}

              {error && <div role="alert" style={{ marginTop: 12, fontSize: 12, color: '#b42318', lineHeight: 1.6 }}>{error}</div>}
              {status && <div role="status" style={{ marginTop: 12, fontSize: 12, color: connected ? '#067647' : '#475467', lineHeight: 1.6 }}>{status}</div>}

              {(phase === 'printing' || sending) && progress && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ height: 6, background: '#e4e7ec', borderRadius: 3, overflow: 'hidden' }}>
                    <div style={{ width: `${percent}%`, height: '100%', background: '#1d4ed8', transition: 'width .1s' }} />
                  </div>
                  <div style={{ fontSize: 11, color: '#667085', marginTop: 4 }}>
                    正在发送 {progress.sent} / {progress.total} 字节（{percent}%）
                  </div>
                </div>
              )}

              {!connected && (
                <div style={{ marginTop: 14, padding: '10px 12px', background: '#f8fafc', border: '1px solid #e4e7ec', borderRadius: 8 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#344054', marginBottom: 4 }}>看不到蓝牙设备？</div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11, color: '#667085', lineHeight: 1.8 }}>
                    <li>浏览器只显示正在广播的 BLE（低功耗蓝牙）设备；仅支持经典蓝牙 SPP 的打印机不会出现在列表里</li>
                    <li>确认打印机已开机、处于蓝牙模式，且未连接其他手机/电脑或打印软件（已连接时可能停止广播）</li>
                    <li>长按或双击打印机走纸键唤醒蓝牙，将打印机放在 1 米内后重新点击选择</li>
                    <li>macOS：在 系统设置 → 隐私与安全性 → 蓝牙 中允许浏览器使用蓝牙；Windows：确认系统蓝牙已开启</li>
                    <li>可用手机 nRF Connect 扫描验证：能看到打印机广播后再回到本页重新选择</li>
                  </ul>
                </div>
              )}

              <details style={{ marginTop: 14 }}>
                <summary style={{ cursor: 'pointer', fontSize: 12, color: '#475467' }}>高级：自定义服务 UUID</summary>
                <div style={{ marginTop: 8 }}>
                  <input aria-label="自定义服务 UUID" value={customUuid} onChange={(event) => setCustomPrinterUuid(event.target.value)}
                    disabled={busy} placeholder="如 18f0 或完整 128 位 UUID（留空自动探测常见服务）"
                    style={{ ...inputStyle, width: '100%', boxSizing: 'border-box' }} />
                  <div style={{ fontSize: 11, color: '#667085', marginTop: 4, lineHeight: 1.6 }}>
                    默认已包含常见 BLE 串口透传与打印服务。修改会在下次选择设备时生效。
                  </div>
                </div>
              </details>
            </>
          )}
        </div>

        {!unavailable && (
          <div style={{ padding: '12px 18px', borderTop: '1px solid #e4e7ec', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button style={btnStyle} onClick={onClose}>关闭</button>
            {connected ? (
              <>
                <button style={btnStyle} disabled={busy} onClick={() => disconnectPrinter()}>断开连接</button>
                <button style={btnStyle} disabled={busy} onClick={() => openPrinterChooser()}>更换设备</button>
                <button style={btnPrimaryStyle} disabled={busy} onClick={() => void handlePrint()}>
                  {phase === 'printing' || sending ? '发送中…' : status.startsWith('已发送') ? '再次打印' : '打印标签'}
                </button>
              </>
            ) : (
              <button style={btnPrimaryStyle} disabled={userConnecting} onClick={() => openPrinterChooser()}>
                {userConnecting ? '等待选择设备…' : autoConnecting ? '立即连接蓝牙打印机' : '选择蓝牙打印机'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
