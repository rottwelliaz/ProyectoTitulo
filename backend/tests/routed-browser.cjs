async function closeRoutedBrowser(browser) {
  try {
    const pages = browser.contexts().flatMap(context => context.pages());
    await Promise.all(pages.map(page => page.unrouteAll({ behavior: 'wait' })));
  } finally {
    await browser.close();
  }
}

module.exports = { closeRoutedBrowser };
