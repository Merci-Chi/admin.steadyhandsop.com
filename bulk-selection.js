/* One range anchor per list. Call clear() when the underlying filter changes. */
(() => {
  'use strict';
  function create(selected = new Set()) {
    let anchor = null;
    const api = {
      selected,
      click(id, orderedIds, event = {}) {
        id = String(id);
        const ids = orderedIds.map(String);
        const a = ids.indexOf(anchor), b = ids.indexOf(id);
        if (event.shiftKey && a >= 0 && b >= 0) {
          if (!(event.ctrlKey || event.metaKey)) selected.clear();
          ids.slice(Math.min(a,b), Math.max(a,b)+1).forEach(item => selected.add(item));
        } else {
          if (selected.has(id)) selected.delete(id);
          else selected.add(id);
          anchor = id;
        }
        return selected;
      },
      setPage(ids, checked = true) {
        ids.forEach(id => checked ? selected.add(String(id)) : selected.delete(String(id)));
        anchor = null;
        return selected;
      },
      clear() { selected.clear(); anchor = null; },
      key(event, ids) {
        if (event.target?.closest?.('input:not([type=checkbox]),textarea,select,[contenteditable=true]')) return false;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='a') api.setPage(ids,true);
        else if (event.key === 'Escape' && selected.size) api.clear();
        else return false;
        event.preventDefault();
        return true;
      }
    };
    return api;
  }
  window.SHSelection = {create};
})();
