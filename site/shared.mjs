export function route(doc, section = '', anchor = '') {
  const params = new URLSearchParams({ doc });
  if (section) params.set('section', section);
  return `?${params}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`;
}

export function tokenize(text) {
  // Character tokens also match Chinese phrases that are not dictionary words.
  return text.toLowerCase().match(/[\p{Script=Han}]|[\p{L}\p{N}_]+/gu) || [];
}

export const categoryGroups = [
  { id: 'ai', label: 'AI 与智能', match: /AI|模型|短剧/i },
  { id: 'dev', label: '开发与代码', match: /IDE|代码编辑器|开发环境|Git|文本编辑器|代码格式化|Visual Studio|抓包调试|性能压测/i },
  { id: 'data', label: '数据与接口', match: /数据库|Redis|API|Kafka|报表制作/i },
  { id: 'ops', label: '运维与部署', match: /SSH|远程连接|Linux|Nginx|Docker|网络管理|内网穿透|堡垒机|建站/i },
  { id: 'docs', label: '文档与设计', match: /画图|文档和知识库|Markdown|原型设计|PDF|OCR|图像处理/i },
  { id: 'office', label: '办公与平台', match: /文件|项目管理|截图|音乐|邮件|在线工具箱|Mac|Windows|抢票|Edge|Chrome/i },
  { id: 'other', label: '其他工具' },
];

export function categoryGroupFor(title) {
  return categoryGroups.find((group) => group.match?.test(title)) || categoryGroups.at(-1);
}

export const searchOptions = {
  fields: ['title', 'text', 'category'],
  storeFields: ['title', 'text', 'category', 'doc', 'section', 'anchor'],
  tokenize,
  searchOptions: {
    boost: { title: 5, category: 2 },
    prefix: true,
    combineWith: 'AND',
  },
};
