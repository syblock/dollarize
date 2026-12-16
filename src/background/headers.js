// bonbast answers {"reset":"1"} unless the POST carries its own Referer, which
// fetch() is not allowed to set. tabIds [-1] limits the rule to requests made
// outside tabs, so browsing bonbast.com is untouched.
export const RULE = {
  id: 1,
  priority: 1,
  action: {
    type: 'modifyHeaders',
    requestHeaders: [{ header: 'referer', operation: 'set', value: 'https://bonbast.com/' }],
  },
  condition: {
    urlFilter: '|https://bonbast.com/json',
    requestMethods: ['post'],
    resourceTypes: ['xmlhttprequest'],
    tabIds: [-1],
  },
};

export async function ensureHeaderRule(api) {
  await api.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [RULE.id],
    addRules: [RULE],
  });
}
