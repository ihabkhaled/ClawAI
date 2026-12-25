import { FILES_FROM_CHAT_SECTION_IDS } from '@/constants/files-from-chat.constants';
import { Locale } from '@/enums/locale.enum';
import type { FilesFromChatContent } from '@/types/features-cluster.types';

export const ZH_FILES_FROM_CHAT_CONTENT: FilesFromChatContent = {
  cardSummary: '用几个字就能让它撰写、转换、裁剪、合并、翻译或比较文件，并在聊天中拿到真正的文件。',
  page: {
    seo: {
      title: '在聊天中创建、转换和编辑文件',
      description:
        '几个字就能换来一个真正的文件：撰写新文档、转换格式、裁剪、合并、把扫描件变成文字、翻译整份文档，还可以发送到你自己的邮箱或 Google Drive，并且每次发送都要先由你确认，绝不会自动寄出。',
      keywords: ['聊天中转换文件', 'AI 文件转换', 'AI 编辑文档'],
    },
    eyebrow: '功能',
    title: '在聊天中创建、转换和编辑文件',
    summary:
      '附上一个文件，或者从零开始，用几个字说出你想要什么，一个真正的文件就会回到对话里。ClawAI 会撰写新文件、转换和编辑你已有的文件，做不到时也会直说。',
    sections: [
      {
        id: FILES_FROM_CHAT_SECTION_IDS.ASK,
        heading: '几个字就够了',
        paragraphs: [
          '你不需要写很长的提示。ClawAI 会把你的话、你附上的内容和之前的对话放在一起读，判断是哪个文件、要做什么、用什么格式，并告诉你它替你选了什么，例如你没有说明的格式。',
          '缺少必要信息时，它只问一个简短的问题。如果你要的类型它做不了，它会直接说明并列出能做的类型，而不是给你一个只改了名字的文件。',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CREATE,
        heading: '撰写新文件',
        paragraphs: [
          '你描述内容，模型来写。然后由 ClawAI 自己的代码构建文件，所以表格有真正的单元格，演示文稿有真正的幻灯片，模型还会用你的语言给文件命名。',
          '任何一条回答也可以一键导出为 Markdown、TXT、HTML、DOCX、PDF、XLSX、PPTX 或 ZIP。导出永远不计入你每日的文件数。',
        ],
        items: [
          {
            title: '文档与数据',
            body: 'PDF、DOCX、XLSX、PPTX、CSV、JSON、HTML、Markdown、TXT、ODT、RTF 和 EPUB。',
          },
          {
            title: '日历、联系人与字幕',
            body: 'ICS、VCF、SRT 和 VTT，另有笔记本（IPYNB）、LaTeX（TEX）和简单的 3D 形状（STL）。',
          },
          {
            title: '图表与示意图',
            body: '流程图、思维导图、时间线，以及用你的数字画出的图表，格式为 PNG 或 SVG。',
          },
          {
            title: '网站与小型项目',
            body: '多个文件放进一个 ZIP。会检查链接和语法，但不会安装或运行任何东西。',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CONVERT,
        heading: '转换你已有的文件',
        paragraphs: [
          '这项工作由转换程序完成，而不是让模型重新敲一遍你的文件。行、画面和声音都来自你自己的文件，每个结果都会重新打开并检查后才交给你。',
        ],
        items: [
          {
            title: '数据与表格',
            body: 'CSV、TSV、JSON、YAML、XML、TOML、XLSX、ODS 和 Parquet 之间互转，也可输出为 SQL。',
          },
          {
            title: '图片',
            body: '从 PNG、JPG、WEBP、GIF、TIFF、BMP、HEIC 或 SVG 转为 PNG、JPG、WEBP、GIF、TIFF、BMP、ICO，或合成一个 PDF。',
          },
          {
            title: '音频与短视频',
            body: 'MP3、WAV、M4A、OGG、OPUS 和 FLAC；MP4、MOV、WEBM 和 MKV。视频还可以变成 GIF、静态画面，或只取出声音。',
          },
          { title: 'PDF 页面', body: '把页面转成 PNG 或 JPG 图片，或把文字转成 TXT。' },
          {
            title: '扫描件与文字照片',
            body: 'TXT、Markdown、DOCX、可搜索的 PDF，或 XLSX、CSV 表格。它会告诉你识别有多可靠、哪些地方需要核对。',
          },
          {
            title: '压缩包',
            body: '把文件打包成 ZIP、7Z、TAR 或 TAR.GZ。RAR 只能打开，不能创建。',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.EDIT,
        heading: '直接编辑文件本身',
        paragraphs: [
          '编辑只改你要求的部分，其余保持不变。如果要改的内容在文件里找不到，或者可能对应好几处，就不会生成文件，并会告诉你原因。',
        ],
        items: [
          {
            title: 'PDF',
            body: '合并、拆分、挑选、重排或旋转页面，压缩，填写表单，添加密码，或去掉你知道的密码。',
          },
          {
            title: 'Word、Excel 和 PowerPoint',
            body: '在原处修改文字、单元格、行或幻灯片。你没有提到的样式、图片和图表都保持原样。',
          },
          { title: '图片', body: '调整尺寸、裁剪、旋转或压缩，也可以压到你指定的大小。' },
          { title: '声音与视频', body: '裁剪、拼接、静音、调整尺寸、压缩，或改变速度和音量。' },
          { title: '表格', body: '筛选、排序、去重、选择列、合并或拆分。' },
          { title: '压缩包', body: '只取出你点名的文件，或给 ZIP、7Z 加上密码。' },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.WHOLE_FILE,
        heading: '翻译、比较或批量填写',
        paragraphs: [
          '有些任务不止一次转换那么简单。它们会读完整个文件，然后交还给你一个文件，而不是一大段需要复制的文字。',
        ],
        items: [
          {
            title: '翻译整份文档',
            body: 'DOCX、XLSX、PPTX、SRT、VTT、TXT 和 Markdown 会保留格式和设计。翻译后的 PDF 不保留页面版式。',
          },
          { title: '比较两个版本', body: '一份报告，列出两份文档、表格或文本文件之间的变化。' },
          {
            title: '用表格填写模板',
            body: '每行生成一份 Word 或文本文档，或者把全部放进一个 ZIP。无法填写的行会列出来。',
          },
          {
            title: '把图片做成短视频',
            body: '按顺序排列你的图片，如果你加上音频文件，就会配上声音。',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.DELIVERY,
        heading: '交付，以及你已有的文件',
        paragraphs: [
          '完成的文件会出现在聊天中，并带有下载按钮；多个结果可以用一个按钮下载。只有你能下载它们。',
          '你可以让 ClawAI 把文件用邮件发给你，或保存到你的 Google Drive。它只能发往你账户的邮箱地址或你自己连接的 Drive，卡片会显示目的地，在你按下按钮之前什么都不会发出。只有配置了邮件发送的地方才能使用邮件。',
          '说一句“上周的那个 PDF”，ClawAI 就会按名称、类型和日期搜索你的文件。它也能删除文件，但只限它列出的那些，并且要等你说“是”之后。',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CHECKS,
        heading: '交给你之前先检查',
        paragraphs: [
          '你上传的文件会先扫描恶意软件，然后才会被打开；完成的文件在保存前会再扫描一次。如果扫描程序无法给出结果，任务就会被拒绝。',
          '转换在一个独立的服务中进行，它不能上网，没有数据库，也不掌握任何机密。转换后的图片、视频和 PDF 会去掉位置和设备信息，除非你要求保留。',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.LIMITS,
        heading: '把限制说清楚',
        paragraphs: [
          '超过限制时，任务会被拒绝，并显示具体数字。不会在不告诉你的情况下截短任何内容。这些是初始限制，ClawAI 的运营方可以修改。',
          '转换、裁剪、合并和打包 ZIP 本身不消耗令牌，每个方案都有单独的每日次数。模型撰写的文件另有每日次数，同时也会使用你的常规额度。失败的任务不会扣减任何一种次数。',
        ],
        items: [
          { title: '单个任务', body: '文件总共不超过 50 MB。PDF 最多 500 页。' },
          { title: '视频', body: '最长 60 秒、25 MB、720p。GIF 最长 15 秒。' },
          { title: '音频', body: '最长 5 分钟、15 MB。' },
          {
            title: '扫描件',
            body: '最多 20 页，支持英语、阿拉伯语、波斯语、法语、德语、西班牙语、葡萄牙语、意大利语、俄语、中文、日语、印地语、泰语、乌尔都语、希伯来语、孟加拉语、韩语和越南语。',
          },
          { title: '邮件与 Drive', body: '邮件最大 10 MB，Google Drive 最大 15 MB。' },
          {
            title: '暂不支持',
            body: '无法在保留页面版式的情况下把 Word、Excel 或 PowerPoint 文件转换为 PDF。ClawAI 不制作程序或 RAR 压缩包，也不破解密码或复制保护。它也无法更改现有 Office 文件中的粗体、字体、颜色、边框、数字格式或其他格式。删除工作簿中的一行不会留下空行：下面的行会上移，公式随之调整。如果无法安全完成，则不做任何更改，例如某个公式单独引用了该行的单元格，或工作表含有 Excel 表格、批注或数据透视表。',
          },
        ],
      },
    ],
    requestExamples: {
      heading: '人们怎么说，得到什么',
      intro: '本站每种语言各举一例。你可以用平时书写的语言提出请求。',
      givenLabel: '附件',
      madeLabel: '你会得到',
      note: '这些只是示例，不是固定的命令清单。你的请求由模型来理解，可能会有误解，使用文件前请先检查。',
      outcomes: {
        [Locale.EN]: { given: '一张 iPhone 照片（HEIC）', made: '同一张图片的 PNG，不含位置信息' },
        [Locale.AR]: { given: '一段短视频', made: '其中的声音，MP3 格式' },
        [Locale.DE]: { given: '一个 PDF', made: '只含第 3 到 5 页的 PDF' },
        [Locale.ES]: { given: '一个 CSV 文件', made: '行内容相同的 XLSX 表格' },
        [Locale.FA]: { given: '一张大照片', made: '同一张照片的更小文件' },
        [Locale.FR]: { given: '两个 PDF 文件', made: '按发送顺序合成的一个 PDF' },
        [Locale.HI]: { given: '一页扫描件', made: '写有其中文字的 TXT 文件' },
        [Locale.IT]: { given: '一段短视频', made: '前 20 秒做成的新视频' },
        [Locale.JA]: { given: '一份合同的两个版本', made: '两者之间变化的报告' },
        [Locale.PT]: { given: '好几个文件', made: '包含全部文件的一个 ZIP' },
        [Locale.RU]: { given: '一份文本文档', made: '根据它撰写的 PPTX 演示文稿' },
        [Locale.TH]: { given: '一份 Word 文档', made: '保留设计的英文版同一文档' },
        [Locale.ZH]: { given: '一张印刷表格的照片', made: 'XLSX 表格，并附上需要核对的单元格清单' },
      },
    },
    faq: [
      {
        question: 'ClawAI 能创建哪些类型的文件？',
        answer:
          '文档与数据可以是 PDF、DOCX、XLSX、PPTX、CSV、JSON、HTML、Markdown、TXT、ODT、RTF 和 EPUB；日历、联系人和字幕可以是 ICS、VCF、SRT 和 VTT；示意图为 PNG 或 SVG；项目为 ZIP。如果你要别的类型，它会告诉你可以用什么代替。',
      },
      {
        question: '它能把我的 Word 文档变成 PDF 吗？',
        answer:
          '不能保持相同的页面版式。文字可以重新排成一个新的 PDF，ClawAI 会告诉你原来的设计没有保留。如果需要完全一致的副本，请从制作该文档的软件中导出 PDF。',
      },
      {
        question: '我必须用英文写吗？',
        answer:
          '不必。用你平时书写的语言提出即可，长短都行。网站以及与你的文件有关的提示提供十三种语言。',
      },
      {
        question: '转换文件会消耗我的令牌吗？',
        answer:
          '转换本身不会。转换、裁剪、合并和打包 ZIP 都不使用模型，计入单独的每日次数，具体取决于你的方案。撰写、翻译或改写文件需要模型，因此会使用你的常规额度。',
      },
      {
        question: '文件可以下载多久？',
        answer:
          '模型撰写的文件可以在一小时内下载。之后请在聊天中打开它的卡片重新构建。转换和编辑过的文件会像你自己上传的文件一样保留在“文件”中。',
      },
      {
        question: '任务失败会怎样？',
        answer:
          '不会生成文件，也不会扣减你每日的文件数，提示会说明原因：文件被锁定、过长、已损坏，或者属于无法转换的类型。',
      },
    ],
    productNote: '每个请求都会与同一张受支持任务表核对，因此模型无法承诺一种并不存在的格式。',
  },
};
