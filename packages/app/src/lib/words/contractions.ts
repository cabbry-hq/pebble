/**
 * Contractions typed without the apostrophe. "cant" and "wont" are real but
 * rare words, so the contraction wins.
 */
export const CONTRACTIONS: Record<string, string> = {
  dont: "don't",
  doesnt: "doesn't",
  didnt: "didn't",
  cant: "can't",
  wont: "won't",
  isnt: "isn't",
  arent: "aren't",
  wasnt: "wasn't",
  werent: "weren't",
  hasnt: "hasn't",
  havent: "haven't",
  hadnt: "hadn't",
  couldnt: "couldn't",
  wouldnt: "wouldn't",
  shouldnt: "shouldn't",
  mustnt: "mustn't",
  neednt: "needn't",
  im: "I'm",
  ive: "I've",
  youre: "you're",
  youve: "you've",
  youll: "you'll",
  youd: "you'd",
  theyre: "they're",
  theyve: "they've",
  theyll: "they'll",
  theyd: "they'd",
  weve: "we've",
  thats: "that's",
  whats: "what's",
  theres: "there's",
  heres: "here's",
  wheres: "where's",
  whos: "who's",
  hows: "how's",
  shes: "she's",
  hes: "he's",
  itll: "it'll",
  lets: "let's",
  aint: "ain't",
  yall: "y'all",
};

/**
 * Contractions aren't in the ranked list, so they're scored as if they were
 * this common (about the rank of "want" or "think").
 */
export const CONTRACTION_RANK = 100;
/** A typed apostrophe says a contraction was meant: "ins't", "does'nt". */
export const APOSTROPHE_BONUS = 3;
/**
 * Contractions whose apostrophe-less form is a real word ("ill", "were",
 * "shell", "wed") or too rare to guess at: known when typed with the
 * apostrophe, never suggested for the bare form.
 */
const MORE_CONTRACTIONS =
  "i'll i'd we're we'll we'd he'll he'd she'll she'd it'd that'll that'd there'll there'd who'll who'd what'll what'd what're where'd how'd why'd would've could've should've might've must've shan't o'clock ma'am";
export const CONTRACTION_SPELLINGS = new Set([
  ...Object.values(CONTRACTIONS).map((w) => w.toLowerCase()),
  ...MORE_CONTRACTIONS.split(" "),
]);

/**
 * Pieces of contractions the subtitles' tokenizer counted as words ("ain" of
 * "ain't", "ll" of "we'll"): never one half of a split.
 */
export const FRAGMENTS = new Set(
  "ain aren couldn didn doesn don hadn hasn isn mustn needn shouldn wasn weren wouldn ll re ve".split(" "),
);
