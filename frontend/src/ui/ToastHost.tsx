import { useEffect, useRef } from 'react';
import { Toaster, toast as sonnerToast } from 'sonner';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';

const ERROR_RE = /失败|错误|无法|无效|不一致|不存在|拒绝|超时|异常|报错|不能为空|format|invalid|failed|error/i;
const WARN_RE = /注意|警告|离线|需要先|请先|尚未|取消|已关闭|未选择|缺少|缺失|busy|warning/i;
const SUCCESS_RE = /已保存|已复制|已安装|装好了|完成|成功|已启用|已切换|已恢复|已显示|已设为|已删除|已清空|已重置|已创建|已更新|已应用|已解散|saved|copied|success/i;

function classifyToast(text: string): 'error' | 'warning' | 'success' | 'neutral' {
  if (ERROR_RE.test(text)) return 'error';
  if (WARN_RE.test(text)) return 'warning';
  if (SUCCESS_RE.test(text)) return 'success';
  return 'neutral';
}

export const CORNER_HUD_TOASTER_ID = 'corner-hud';

export function ToastHost() {
  const { ts } = useI18n();
  const toastState = useAppStore((s) => s.toast);
  const theme = useAppStore((s) => s.theme);
  const lastIdRef = useRef(0);

  useEffect(() => {
    if (!toastState.visible || !toastState.message || toastState.id === lastIdRef.current) {
      return;
    }
    lastIdRef.current = toastState.id;
    const text = ts(toastState.message);
    const kind = classifyToast(text);
    const duration = Math.min(8000, Math.max(3200, text.length * 85));

    if (kind === 'error') {
      sonnerToast.error(text, { id: `app-toast-${toastState.id}`, duration });
    } else if (kind === 'warning') {
      sonnerToast.warning(text, { id: `app-toast-${toastState.id}`, duration });
    } else if (kind === 'success') {
      sonnerToast.success(text, { id: `app-toast-${toastState.id}`, duration });
    } else {
      sonnerToast(text, { id: `app-toast-${toastState.id}`, duration });
    }
  }, [toastState.id, toastState.visible, toastState.message, ts]);

  return (
    <>
      <Toaster
        position="bottom-center"
        theme={theme}
        richColors={false}
        closeButton
        expand={false}
        visibleToasts={3}
        gap={8}
        offset={20}
        toastOptions={{
          className: 'ui-sonner-toast',
        }}
      />
      <Toaster
        id={CORNER_HUD_TOASTER_ID}
        position="bottom-right"
        theme={theme}
        richColors={false}
        expand
        visibleToasts={4}
        gap={10}
        offset={20}
        className="ui-corner-hud-toaster"
      />
    </>
  );
}
