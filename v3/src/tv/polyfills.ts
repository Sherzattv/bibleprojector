/**
 * Чего нет в Chromium 53 (LG 2018) и 56 (Samsung 2018). Синтаксис понижает
 * сборка, а методы стандартной библиотеки — нет, поэтому они здесь.
 */

if (!String.prototype.padStart) {
  String.prototype.padStart = function (length: number, fill = ' ') {
    let s = String(this)
    while (s.length < length) s = fill + s
    return s
  }
}
if (!Object.values) {
  Object.values = (o: Record<string, unknown>) => Object.keys(o).map((k) => o[k])
}
if (!Object.entries) {
  Object.entries = (o: Record<string, unknown>) =>
    Object.keys(o).map((k) => [k, o[k]] as [string, unknown])
}
