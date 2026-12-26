export const examplesZh = [
  {
    "id": "data",
    "title": "实验数据分析",
    "summary": "多了一行，结论会变吗？",
    "question": "同样播种 120 粒，处理组第 7 天的萌发率比对照组高多少？",
    "materials": [
      {
        "title": "记录表里有什么",
        "text": "沿用开源包的虚构幼苗案例。每盆 10 粒。原表 25 行，编号 C01 的两行完全相同。T06 缺第 14 天株高，但第 7 天萌发数有记录。"
      },
      {
        "title": "独立花盆的萌发数",
        "text": "对照组 C01 到 C12 为 6、7、6、7、5、7、6、6、5、7、6、7。处理组 T01 到 T12 为 8、7、8、7、8、7、8、8、7、8、7、8。"
      }
    ],
    "steps": [
      {
        "title": "先确认观测单位",
        "text": "比较单位是花盆。去掉 C01 完全重复的那一行，保留 24 盆。株高缺失不影响这次萌发率统计。"
      },
      {
        "title": "算出两种不同的差距",
        "text": "两组分别萌发 75 粒和 91 粒。绝对差是多出的 16 粒除以 120，换算成百分点。相对增幅则用 16 除以对照组的 75。"
      }
    ],
    "results": [
      {
        "label": "对照组",
        "value": "62.5%"
      },
      {
        "label": "处理组",
        "value": "75.8%"
      },
      {
        "label": "绝对差",
        "value": "+13.3 个百分点"
      }
    ],
    "conclusion": "在这份虚构样本中，处理组萌发率较高，相对增幅约为 21.3%。",
    "limits": "这里只描述样本。没有做显著性检验，不能由此断定对其他条件也有效。",
    "prompt": "我想知道手头的数据能回答什么问题。请先问我想比较什么、每条记录代表什么，等我回答后再继续。拿到材料后，先列出重复、缺失和分组问题，说明它们会怎样影响结果。给出可复查的计算方法，区分绝对变化与相对变化。未经确认不要运行脚本或改动原始文件。"
  },
  {
    "id": "idea",
    "title": "科研方向探索",
    "summary": "把模糊的兴趣变成能回答的问题",
    "question": "“自习室安静一点，人就更专注吗？”怎么把这个想法变成研究问题？",
    "materials": [
      {
        "title": "最初的观察",
        "text": "两位同学感觉安静时更容易完成校对。这个印象只是线索。"
      },
      {
        "title": "手头的条件",
        "text": "有两间自习室、不同难度的校对材料和一周时间。暂时没有可以分析的结果。"
      }
    ],
    "steps": [
      {
        "title": "先问清楚“专注”指什么",
        "text": "读得更快、漏掉的错误更少、感觉更轻松，分别需要不同的测量。这里先选固定时间内的漏检比例。"
      },
      {
        "title": "再问还有哪些解释",
        "text": "如果安静的房间也更亮，就无法区分声音和光照的影响。可以先比较同一地点、不同噪声时段的表现，并记录光照与题目难度。"
      }
    ],
    "results": [
      {
        "label": "拟观察的条件",
        "value": "环境噪声"
      },
      {
        "label": "主要指标",
        "value": "漏检比例"
      },
      {
        "label": "还要记录",
        "value": "时段与难度"
      }
    ],
    "conclusion": "可先问，在同一自习室做难度相近的校对任务时，环境噪声与漏检比例有什么关系？",
    "limits": "这是研究问题，尚无数据支持任何方向的结论。观察到关联也不能直接解释为因果。",
    "prompt": "我对一个现象感兴趣，还没有确定学科方法或研究问题。请从“你最近好奇的现象是什么”开始，每轮只问一个会影响方向的关键问题。了解已有材料和现实限制后，提出两个能区分不同解释的问题，说明分别需要什么证据、最难解决的局限是什么。不要预设结果。"
  },
  {
    "id": "evidence",
    "title": "文献证据整理",
    "summary": "两份材料能支持同一个说法吗？",
    "question": "现有材料能支持“检索练习能长期改善学习效果”吗？",
    "materials": [
      {
        "title": "虚构材料甲 · 结果节选",
        "text": "某班自愿参加者分组练习。检索组次日测验均分更高。没有报告分组前成绩，也没有一个月后的数据。"
      },
      {
        "title": "虚构材料乙 · 仅有摘要",
        "text": "另一组研究者在四周后询问参与者的学习信心。检索组自评更高。摘要未提到客观测验分数。"
      }
    ],
    "steps": [
      {
        "title": "拆开结论中的条件",
        "text": "先把“长期”暂定为四周或更久，把“学习效果”限定为客观测验表现。"
      },
      {
        "title": "逐项核对",
        "text": "甲的指标匹配，时间不符。乙的时间匹配，指标不符。两篇材料分别满足一个条件，不能拼成同时满足两个条件的证据。"
      }
    ],
    "results": [
      {
        "label": "材料甲",
        "value": "次日测验"
      },
      {
        "label": "材料乙",
        "value": "四周后自评"
      },
      {
        "label": "直接支持",
        "value": "暂无"
      }
    ],
    "conclusion": "现有材料提示短期表现或主观感受可能不同。要判断长期效果，还需查看四周后的客观测验。",
    "limits": "两份摘录均为虚构，没有真实引文。缺少直接证据也不能证明效果不存在。",
    "prompt": "我想判断一条说法是否有证据支持。先问我最想核实的那句话，再和我确认对象、比较条件和判断标准。请把我提供的每份材料对应到具体结论，标明来源位置、全文或摘要、支持程度和缺口。不要把不同研究各自满足的条件拼成同一项证据。缺少来源时直接说明。"
  },
  {
    "id": "review",
    "title": "科研成果复核",
    "summary": "同一组数字，为什么摘要写错了？",
    "question": "一份摘要声称“耗时下降六成，准确率不变”，两部分都可靠吗？",
    "materials": [
      {
        "title": "虚构摘要",
        "text": "采用新流程后，完成同一批任务的总时间下降 60%，准确率不变。"
      },
      {
        "title": "原始汇总",
        "text": "旧流程用时 50 分钟，20 项中 18 项正确。新流程用时 30 分钟，20 项中 17 项正确。仅有一次记录。"
      }
    ],
    "steps": [
      {
        "title": "检查分母",
        "text": "30 分钟占原来 50 分钟的六成。节省的是 20 分钟，占原来时间的四成。"
      },
      {
        "title": "分别检查每条论断",
        "text": "旧流程正确率为 90%，新流程为 85%。少答对一项，差 5 个百分点。没有足够证据证明两者等效。"
      }
    ],
    "results": [
      {
        "label": "节省时间",
        "value": "40%"
      },
      {
        "label": "正确率变化",
        "value": "−5 个百分点"
      },
      {
        "label": "复核意见",
        "value": "修改两处"
      }
    ],
    "conclusion": "在本次记录中，新流程用时少了 20 分钟，正确项数少了一项。",
    "limits": "一次观测不能说明长期平均表现，仍需重复比较。这份虚构样本不评价实际软件。",
    "prompt": "请帮我复核将要交付的成果。先确认成果形式、重要结论与依据，再把每条可核实的说法对应到原始证据。检查单位、分母、比较基准、前提和不确定性。按影响大小列出具体位置、问题、建议改法与尚缺的材料。先给复核意见，等我确认再改原件。"
  }
]

export const examplesEn = [
  {
    "id": "data",
    "title": "Analyze experimental data",
    "summary": "What changes when a row appears twice?",
    "question": "Of 120 seeds sown in each group, how much higher was day-seven germination in the treatment group?",
    "materials": [
      {
        "title": "The records",
        "text": "This is the fictional seedling trial in the source package. Each pot has ten seeds. The table has 25 rows including two identical rows for C01. T06 has no height measurement on day 14 but has a count for day seven."
      },
      {
        "title": "Counts per unique pot",
        "text": "Controls C01–C12 yielded 6, 7, 6, 7, 5, 7, 6, 6, 5, 7, 6, 7. Treated pots T01–T12 yielded 8, 7, 8, 7, 8, 7, 8, 8, 7, 8, 7, 8."
      }
    ],
    "steps": [
      {
        "title": "Identify the observation unit",
        "text": "The pot is the unit. Removing the duplicate C01 row leaves 24 pots. A missing height has no bearing on this germination count."
      },
      {
        "title": "Choose the right denominator",
        "text": "75 control seeds and 91 treated seeds germinated. Divide the difference of 16 by 120 for the absolute rate difference, or by the control count of 75 for relative change."
      }
    ],
    "results": [
      {
        "label": "Control",
        "value": "62.5%"
      },
      {
        "label": "Treatment",
        "value": "75.8%"
      },
      {
        "label": "Absolute difference",
        "value": "+13.3 percentage points"
      }
    ],
    "conclusion": "The treated group had a higher rate in this fictional sample. The relative increase was about 21.3%.",
    "limits": "This descriptive example includes no significance test and cannot establish effectiveness in other settings.",
    "prompt": "Help me find out what my data can answer. First ask what I want to compare and what each record represents. Wait for my answer. When I share data, flag duplicates, missing values and grouping issues. Explain their implications and give a calculation I can check, distinguishing absolute and relative changes. Ask before running scripts or changing original files."
  },
  {
    "id": "idea",
    "title": "Explore a question",
    "summary": "Turn an observation into a testable question",
    "question": "How could we study whether a quiet study room helps people concentrate?",
    "materials": [
      {
        "title": "Initial observation",
        "text": "Two students feel proofreading is easier in a quiet room. This impression gives us a starting point."
      },
      {
        "title": "Available resources",
        "text": "Two study rooms, proofreading tasks of varying difficulty and one week. There are no results yet."
      }
    ],
    "steps": [
      {
        "title": "Define concentration",
        "text": "Speed, missed errors and perceived ease measure different things. Start with the proportion of errors missed in a fixed time."
      },
      {
        "title": "Consider other explanations",
        "text": "If the quieter room is also brighter, sound and light are hard to separate. Compare periods in the same room with different noise levels and record lighting and task difficulty."
      }
    ],
    "results": [
      {
        "label": "Exposure",
        "value": "Ambient noise"
      },
      {
        "label": "Outcome",
        "value": "Missed errors"
      },
      {
        "label": "Also record",
        "value": "Time and difficulty"
      }
    ],
    "conclusion": "In the same room, how does ambient noise relate to the proportion of errors missed on comparable proofreading tasks?",
    "limits": "This is a question. No data support a direction yet, and an observed association alone would not establish causation.",
    "prompt": "I am curious about a pattern and have yet to choose a research question or method. Ask what I have noticed recently. Ask one useful question per turn. Once you know my materials and constraints, suggest two questions that distinguish alternative explanations. Explain what evidence each requires and its hardest limitation. Leave the outcome open."
  },
  {
    "id": "evidence",
    "title": "Map the evidence",
    "summary": "Can two sources support a single claim?",
    "question": "Do the sources show that retrieval practice improves learning over the long term?",
    "materials": [
      {
        "title": "Fictional source A · results excerpt",
        "text": "Volunteers in one class practiced in groups. The retrieval group scored higher the next day. Neither baseline scores nor one-month outcomes were reported."
      },
      {
        "title": "Fictional source B · abstract only",
        "text": "After four weeks, a separate study asked about confidence. The retrieval group reported greater confidence. The abstract mentions no objective test scores."
      }
    ],
    "steps": [
      {
        "title": "Specify the claim",
        "text": "For this question, define long term as at least four weeks and learning as objective test performance."
      },
      {
        "title": "Check each study",
        "text": "A has the outcome but too short a follow-up. B has the follow-up but a different outcome. Neither study reports both conditions together."
      }
    ],
    "results": [
      {
        "label": "Source A",
        "value": "Next-day test"
      },
      {
        "label": "Source B",
        "value": "Self-report at week four"
      },
      {
        "label": "Direct support",
        "value": "None yet"
      }
    ],
    "conclusion": "These excerpts suggest possible differences in short-term performance or confidence. We need objective scores at four weeks to assess lasting effects.",
    "limits": "The excerpts are invented and have no real citations. Missing direct evidence does not establish that an effect is absent.",
    "prompt": "Help me assess support for a claim. Ask for the exact claim first. Agree on the population, comparison and criteria with me. Map each supplied source to the relevant claim. Include the source location, whether full text or only an abstract is available, support and gaps. Keep conditions from different studies separate. Flag missing sources."
  },
  {
    "id": "review",
    "title": "Review a result",
    "summary": "Find the error in an abstract",
    "question": "Does the record support both a 60% time saving and unchanged accuracy?",
    "materials": [
      {
        "title": "Fictional abstract",
        "text": "The new workflow cut total time for the same tasks by 60% with unchanged accuracy."
      },
      {
        "title": "Source summary",
        "text": "The old method took 50 minutes and got 18 of 20 items right. The new method took 30 minutes and got 17 of 20 right. There was one run."
      }
    ],
    "steps": [
      {
        "title": "Check the denominator",
        "text": "30 minutes is 60% of the original 50. The saving was 20 minutes, or 40%."
      },
      {
        "title": "Check the other claim separately",
        "text": "Accuracy went from 90% to 85%, a drop of 5 percentage points. One fewer item was correct. There is too little evidence to establish equivalence."
      }
    ],
    "results": [
      {
        "label": "Time saved",
        "value": "40%"
      },
      {
        "label": "Accuracy change",
        "value": "−5 percentage points"
      },
      {
        "label": "Verdict",
        "value": "Revise both claims"
      }
    ],
    "conclusion": "In this run the new workflow took 20 minutes less and got one fewer item right.",
    "limits": "One observation cannot establish average performance. A repeated comparison would help. These invented data do not evaluate real software.",
    "prompt": "Help me review a deliverable. Ask about its format, key claims and supporting materials. Trace each checkable claim to the original evidence. Check units, denominators, baselines, assumptions and uncertainty. Rank findings by impact with locations, proposed revisions and missing materials. Give your review first and wait for my approval before changing the original."
  }
]
