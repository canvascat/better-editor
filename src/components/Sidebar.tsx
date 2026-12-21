import { memo } from "react";
import { FilePlus2, FolderOpen, FolderPlus, Pencil, Trash2 } from "lucide-react";

export const Sidebar = memo(function Sidebar() {
  return (
    <>
      <aside id="sidebar">
        <div className="workspace-head">
          <span id="workspace-dir" title="">
            未打开文件夹
          </span>
          <button
            id="btn-open-folder"
            type="button"
            className="icon-btn"
            title="打开文件夹"
            aria-label="打开文件夹"
          >
            <FolderOpen className="ui-ico" size={16} strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>
        <div className="sidebar-tabs" role="tablist" aria-label="侧栏内容">
          <button
            type="button"
            className="stab active"
            data-pane="files"
            role="tab"
            aria-selected="true"
          >
            文件
          </button>
          <button
            type="button"
            className="stab"
            data-pane="outline"
            role="tab"
            aria-selected="false"
          >
            大纲
          </button>
          <button
            type="button"
            className="stab"
            data-pane="search"
            role="tab"
            aria-selected="false"
          >
            搜索
          </button>
        </div>

        <section id="pane-files" className="spane">
          <div className="pane-actions">
            <button
              id="btn-open-folder-pane"
              type="button"
              className="mini-btn"
              title="打开本地文件夹 (Ctrl+O / Alt+O)"
            >
              打开目录
            </button>
            <button id="btn-new-file" type="button" className="mini-btn" title="在当前目录新建文档">
              新建
            </button>
            <button
              id="btn-new-folder"
              type="button"
              className="mini-btn icon-mini-btn"
              title="在当前目录新建文件夹"
              aria-label="新建文件夹"
            >
              <FolderPlus className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          <ul id="file-tree" className="tree-list" />
        </section>

        <section id="pane-outline" className="spane hidden">
          <ul id="outline-list" className="outline-list" />
        </section>

        <section id="pane-search" className="spane hidden">
          <div className="search-box">
            <input
              id="ws-search-input"
              type="search"
              placeholder="搜索此文件夹，按回车确认"
              aria-label="全文件夹搜索"
            />
            <div id="ws-search-meta" className="search-meta">
              输入关键词检索整个目录
            </div>
          </div>
          <ul id="ws-search-results" className="search-list" />
        </section>
      </aside>

      <div
        id="sidebar-resizer"
        className="sidebar-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="拖拽调整侧栏宽度（双击重置）"
        title="拖动调整侧栏宽度 · 双击重置默认"
      />
    </>
  );
});

export const TreeContextMenu = memo(function TreeContextMenu() {
  return (
    <div
      id="tree-context-menu"
      className="floating-menu context-menu hidden"
      role="menu"
      aria-label="文件树操作"
    >
      <button type="button" className="ctx-item" role="menuitem" data-tree-act="new-file">
        <FilePlus2 className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>新建文档</span>
      </button>
      <button type="button" className="ctx-item" role="menuitem" data-tree-act="new-dir">
        <FolderPlus className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>新建文件夹</span>
      </button>
      <div className="ctx-sep" role="separator" />
      <button type="button" className="ctx-item" role="menuitem" data-tree-act="rename">
        <Pencil className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>重命名</span>
      </button>
      <div className="ctx-sep" role="separator" />
      <button type="button" className="ctx-item danger" role="menuitem" data-tree-act="delete">
        <Trash2 className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>删除</span>
      </button>
    </div>
  );
});
