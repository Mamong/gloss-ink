'use strict';
function createChildReconciler() {
  // Work with WXML rows, not flattened sibling ordinals or a single LIS
  // spanning unrelated loops and static nodes.
  function keyedRanges(values, unwrap) {
    const byList = new Map();
    let range, row;
    for (let index = 0; index < values.length; index++) {
      const value = values[index], info = unwrap(value).keyedRow;
      if (!info) { range = undefined; continue; }
      if (range?.list !== info.list) {
        range = {list: info.list, start: index, rows: []};
        // Never optimize a list that is no longer contiguous in this parent.
        byList.set(info.list, byList.has(info.list) ? null : range);
        row = undefined;
      }
      if (row?.key !== info.row) {
        row = {key: info.row, roots: []};
        range.rows.push(row);
      }
      row.roots.push(value);
    }
    return byList;
  }
  function stablePositions(indexes) {
    // Longest increasing subsequence of old row positions in the new order.
    const tails = [], links = [];
    for (let i = 0; i < indexes.length; i++) {
      let lo = 0, hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (indexes[tails[mid]] < indexes[i]) lo = mid + 1;
        else hi = mid;
      }
      links[i] = tails[lo - 1] ?? -1;
      tails[lo] = i;
    }
    const stable = new Set();
    for (let i = tails.at(-1); i >= 0; i = links[i]) stable.add(i);
    return stable;
  }
  function keyedChanges(previous, entries) {
    const moves = [], handoffs = [], mixed = [];
    if (!entries.some(({node, previous: match}, i) => node.keyedRow && match !== previous[i])) return {moves, handoffs, mixed};
    const oldRanges = keyedRanges(previous, node => node);
    for (const [list, range] of keyedRanges(entries, entry => entry.node)) {
      const before = oldRanges.get(list)?.rows, after = range?.rows;
      if (!before || !after) continue;
      const oldPositions = new Map(before.map((row, i) => [row.key, i]));
      if (oldPositions.size !== before.length || new Set(after.map(row => row.key)).size !== after.length) continue;
      const indexes = after.map(row => oldPositions.get(row.key) ?? -1);
      let stableRoots = true;
      for (let i = 0; i < after.length && stableRoots; i++) {
        if (indexes[i] === -1) {
          stableRoots = after[i].roots.every(({previous}) => !previous);
          continue;
        }
        const a = after[i].roots, b = before[indexes[i]].roots;
        stableRoots = a.length === b.length && a.every(({previous}, j) => previous === b[j]);
      }
      if (!stableRoots) continue;
      const replacement = indexes.indexOf(-1);
      if (replacement !== -1) {
        const retained = indexes.filter(pos => pos !== -1);
        if (retained.length === before.length || !retained.every((pos, i) => i === 0 || pos > retained[i - 1])) continue;
        if (indexes.lastIndexOf(-1) !== replacement || retained.length !== before.length - 1) {
          // All incoming rows are prepared before visiting gaps between the
          // surviving rows. Each gap removes its own old roots, not the whole
          // loop's outgoing roots ahead of unrelated earlier insertions.
          const segments = [];
          let oldStart = 0, newStart = 0;
          for (let i = 0; i <= after.length; i++) {
            if (indexes[i] === -1) continue;
            const oldEnd = indexes[i] ?? before.length;
            const old = before.slice(oldStart, oldEnd).flatMap(row => row.roots);
            const next = after.slice(newStart, i).flatMap(row => row.roots.map(entry => entry.node));
            if (old.length || next.length) {
              const anchor = oldEnd < before.length ? {before: before[oldEnd].roots[0]} : {after: before.at(-1).roots.at(-1)};
              segments.push({old, next, ...anchor});
            }
            oldStart = oldEnd + 1;
            newStart = i + 1;
          }
          mixed.push(segments);
          continue;
        }
        const seen = new Set(retained), removed = before.findIndex((_row, pos) => !seen.has(pos));
        const incoming = after[replacement].roots;
        const handoff = {old: before[removed].roots, next: incoming.map(entry => entry.node)};
        // Replacing the same gap uses its old anchor. Otherwise locate the
        // following survivor, or the boundary after the list when appending.
        if (removed !== replacement) {
          if (replacement + 1 < after.length) handoff.before = after[replacement + 1].roots[0].previous;
          else handoff.after = before.at(-1).roots.at(-1);
        }
        handoffs.push(handoff);
      } else if (before.length === after.length && indexes.some((pos, i) => pos !== i)) {
        const stable = stablePositions(indexes), operations = [];
        let anchor = null;
        for (let i = after.length - 1; i >= 0; i--) {
          const roots = after[i].roots;
          if (stable.has(i)) anchor = roots[0].previous;
          else operations.push({roots, anchor});
        }
        moves.push({start: range.start, old: before.flatMap(row => row.roots), operations: operations.reverse()});
      }
    }
    return {moves, handoffs, mixed};
  }
  function plan(previous, next) {
    const keyed = new Map(previous.filter(node => node.key !== undefined).map(node => [node.key, node]));
    const stable = new Map(previous.filter(node => node.key === undefined && node.identity !== undefined).map(node => [node.identity, node]));
    const identity = node => node.key !== undefined ? 'key:' + node.key : node.identity !== undefined ? 'static:' + node.identity : null;
    const desired = new Set(next.filter(node => identity(node) !== null).map(node => identity(node) + '|' + node.tag));
    const removeFirst = previous.filter(node => identity(node) !== null && !desired.has(identity(node) + '|' + node.tag));
    const removed = new Set(removeFirst), used = new Set();
    const entries = next.map((node, index) => {
      const candidate = node.key !== undefined ? keyed.get(node.key) : node.identity !== undefined ? stable.get(node.identity) : previous[index]?.key === undefined ? previous[index] : undefined;
      const matched = candidate && !removed.has(candidate) && !used.has(candidate) && candidate.tag === node.tag ? candidate : undefined;
      if (matched) used.add(matched);
      return {node, previous: matched};
    });
    return {removeFirst, entries, keyed: keyedChanges(previous, entries), removeLast: previous.filter(node => !used.has(node) && !removed.has(node))};
  }
  return {plan};
}
module.exports = createChildReconciler;
