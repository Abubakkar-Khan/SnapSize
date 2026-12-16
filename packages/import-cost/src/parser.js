const cheerio = require('cheerio');
const { getPackages: getPackagesFromJS, parse } = require('./babel-parser.js');
const { Lang } = require('./langs.js');
const { analyzePythonSource } = require('./python-ast-bridge.js');

function extractScriptFromHtml(html) {
  try {
    const $ = cheerio.load(html);
    const code = $('script').html();
    return code;
  } catch (e) {
    console.error(`ERR`, e);
    return '';
  }
}

function getScriptTagLineNumber(html) {
  const splitted = html.split('\n');
  for (let i = 0; i < splitted.length; i++) {
    if (/<script/.test(splitted[i])) {
      return i;
    }
  }
  return 0;
}

function getPackages(fileName, source, language) {
  if ([Lang.SVELTE, Lang.VUE].some(l => l === language)) {
    const scriptSource = extractScriptFromHtml(source);
    const scriptLine = getScriptTagLineNumber(source);
    return getPackagesFromJS(
      fileName,
      scriptSource,
      Lang.TYPESCRIPT,
      scriptLine,
    );
  } else if ([Lang.TYPESCRIPT, Lang.JAVASCRIPT].some(l => l === language)) {
    return getPackagesFromJS(fileName, source, language);
  } else if (language === Lang.PYTHON) {
    return analyzePythonSource(fileName, source).imports;
  } else {
    return [];
  }
}

function parseSource(source, language) {
  if ([Lang.SVELTE, Lang.VUE].some(l => l === language)) {
    const scriptSource = extractScriptFromHtml(source) || '';
    const lineOffset = getScriptTagLineNumber(source);
    return {
      ast: parse(scriptSource, Lang.TYPESCRIPT),
      lineOffset,
    };
  } else if ([Lang.TYPESCRIPT, Lang.JAVASCRIPT].some(l => l === language)) {
    return {
      ast: parse(source, language),
      lineOffset: 0,
    };
  }
  return null;
}

module.exports = {
  getPackages,
  parseSource,
};
