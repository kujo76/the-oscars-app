/** 23 → "23", 0.5 → "0.5", 222.5 → "222.5" */
export const formatPoints = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));

/** Words for checking things off: movies are seen, custom items are done. */
export const doneWords = (bucket: { novelty: string }) =>
  bucket.novelty === 'movie'
    ? { done: 'seen', open: 'unseen', Done: 'Seen', Open: 'Unseen' }
    : { done: 'done', open: 'to do', Done: 'Done', Open: 'To do' };
