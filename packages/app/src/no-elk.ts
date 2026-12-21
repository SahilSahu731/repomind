// The app always lays out in the ELK Web Worker; this stands in for the main-thread build that
// @repomind/layout loads lazily when no worker is given, so it isn't shipped twice (RM-1303).
export default class NoMainThreadElk {
  constructor() {
    throw new Error("ELK runs in a Web Worker in the standalone map");
  }
}
