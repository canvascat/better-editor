import { memo } from "react";
import { X } from "lucide-react";

export const FindBar = memo(function FindBar() {
  return (
    <div id="findbar" className="hidden" role="region" aria-label="页内查找与替换">
      <input id="find-input" type="search" placeholder="查找…" aria-label="查找关键词" />
      <span id="find-count">0/0</span>
      <button id="find-prev" type="button" title="上一个">
        ↑
      </button>
      <button id="find-next" type="button" title="下一个">
        ↓
      </button>
      <input id="replace-input" type="text" placeholder="替换为…" aria-label="替换文本" />
      <button id="replace-one" type="button">
        替换
      </button>
      <button id="replace-all" type="button">
        全部
      </button>
      <button id="find-close" type="button" title="关闭 (Esc)" aria-label="关闭查找条">
        <X className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
});
