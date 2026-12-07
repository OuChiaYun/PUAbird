"""Builds class-diagram.drawio: the modules in src/ and the objects they create.

The bot is written as ES modules and factory functions rather than JavaScript classes, so each
module is drawn as a «module» box listing its exports, and each object a factory returns (the
database stores, Bird, Thread) is drawn as a class. Run from the project root:

    python docs/class-diagram/generate.py

then export the PNG with draw.io (see README.md in this folder).
"""
from html import escape
from pathlib import Path

OUT = Path(__file__).with_name('class-diagram.drawio')
WIDTH = 300
LINE = 17
GAP = 34

# name: (stereotype, fields, methods)
CLASSES = {
    'bot.mjs': ('entry point', [
        'threads : Map&lt;threadId, Thread&gt;',
        'client : Discord Client',
        'bird : Bird',
    ], [
        'generateReply(state, task, context)',
        'rollCall(channelId, thread)',
        'publishLeaderboard(channelId, thread, day)',
        'publishGoalAnnouncements(channelId, thread)',
        'runCheckinCommand(thread, interaction, day)',
        'runMentionCommand(thread, message, input)',
        'registerLeaderboardPreview()',
    ]),
    'Thread': ('in-memory object', [
        'state : ThreadState',
        'recentQuips : string[]',
        'running : boolean',
        'goalsRunning : boolean',
    ], []),
    'config.mjs': ('module', [
        'token : string',
        'channelIds : string[]',
        'backend : "codex" | "openai"',
        'key, model, codexBin',
    ], []),
    'commands.mjs': ('module', [
        'checkinCommands : SlashCommandBuilder[]',
    ], [
        'handleCheckinCommand(interaction, …)',
        'canManageLeaderboard(interaction)',
    ]),
    'intent.mjs': ('module', [
        'commandInstructions : string',
    ], [
        'looksLikeCommand(input)',
        'parseCommand(line)',
        'ruleCommand(input)',
        'commandContext(input, checkins, userId, day, now)',
        'slashCommand(command)',
        'messageInteraction(message, commandName, options)',
    ]),
    'leaderboard.mjs': ('module', [], [
        'scheduledLeaderboardDay(now, today, time)',
        'buildDailyLeaderboard(rows, bird, heading, goals, recentNotes)',
        'noteOf(pages)',
        'preview(value, length)',
    ]),
    'goals.mjs': ('module', [
        'morningGoalTime = "11:00"',
    ], [
        'goalDeadline(value, today, now)',
        'goalLine(goal)',
        'goalBoard(rows, heading, now, markOverdue)',
        'buildMorningBoard(goals, bird, now, recentNotes, heading)',
        'nextMorningAt(now, today)',
    ]),
    'chat.mjs': ('module', [
        'CONTEXT_MIN : number',
    ], [
        'chatWindow(messages, since, min)',
        'samplesByAuthor(messages)',
        'threadContext(messages, targetId)',
        'roastRequest(content, botId)',
        'selectMembers(counts, random)',
    ]),
    'messages.mjs': ('module', [], [
        'splitMessage(text, limit = 2000)',
        'packMessages(sections, limit = 2000)',
    ]),
    'ids.mjs': ('module', [], [
        'formatId(id) : "00000001"',
        'parseId(text)',
    ]),
    'time.mjs': ('module', [
        'DAY, timeZone',
    ], [
        'roundAt(now)',
        'taipeiDayAt(now)',
    ]),
    'Bird': ('function object', [], [
        '(task, context) : Promise&lt;string | null&gt;',
        'command(context) : Promise&lt;Command | null&gt;',
    ]),
    'model/bird.mjs': ('module', [
        'BUDGETED_TASK = "被標註聊天"',
    ], [
        'createBird(options) : Bird',
        'generateWithBudget(budget, generate, task, context, …)',
        'parseMentionReply(line)',
    ]),
    'model/codex.mjs': ('module', [], [
        'createCodexRunner(config)',
        'codexLimitSnapshot(result, now)',
        'createCodexLimitsReader(config)',
    ]),
    'ThreadState': ('openState(path)', [
        'budget : MessageBudget',
        'rollCall : RollCallStore',
        'checkins : CheckinsStore',
        'chat : ChatLog',
        'codexBudget : CodexBudget',
    ], [
        'close()',
    ]),
    'CheckinsStore': ('openCheckins(db)', [
        'goals : GoalsStore',
        'posts : ScheduledPostsStore',
    ], [
        'checkin(…)',
        'addGoal(…)',
        'removeRecord(…)',
        'leaderboardRows(day)',
        'completions(day, owner)',
        'leaderboardTime() / setLeaderboardTime(time)',
        'tracking()',
        'leave(owner) / joined(owner)',
    ]),
    'GoalsStore': ('openGoals(db)', [], [
        'add(…)',
        'canComplete(…) / complete(…) / reopen(…)',
        'list()',
        'forOwner(owner)',
        'pendingGoal(…)',
    ]),
    'ScheduledPostsStore': ('openScheduledPosts(db)', [], [
        'get(key)',
        'save(key, pages)',
        'advance(key, sent)',
        'latest(prefix, limit)',
    ]),
    'RollCallStore': ('openRollCall(db)', [], [
        'roster(round) / setRoster(round, users)',
        'get / add / posted / done / finish',
        'saveTurn(…)',
        'recordSpeaker(…) / speakerCounts(…)',
        'recentOpenings(…)',
    ]),
    'MessageBudget': ('openMessageBudget(db)', [], [
        'remaining(key, limit)',
        'reserve(key, limit) / release(key)',
        'prune(…)',
    ]),
    'CodexBudget': ('openCodexBudget(db, limit, now)', [], [
        'get() / sync(…)',
        'prepareNotice(…) / markNotice(…)',
    ]),
    'ChatLog': ('openChatLog(db)', [], [
        'record(…) / recordBird(…)',
        'edit(id, content) / remove(id)',
        'purgeBefore(day)',
        'about(userId, …)',
    ]),
    'db/schema.mjs': ('module', [], [
        'initializeRecords(db)',
    ]),
    'persona/index.mjs': ('module', [
        'instructions : string',
    ], []),
    'persona/character.mjs': ('module', [
        'identity, wording, humor',
        'sparring, output, selfDescription',
    ], []),
    'persona/tasks.mjs': ('module', [
        'material : string',
        'tasks : Record&lt;task, prompt&gt;',
    ], []),
    'persona/moods.mjs': ('module', [
        'dailyMoods',
    ], [
        'pickDailyMood(random)',
    ]),
    'persona/lines.mjs': ('module', [], [
        'codexNotice(…) / blockedNotice',
        'checkinQuip(note) / goalQuip(title)',
        'summaryTip(notes)',
        'noteFallback() / morningNoteFallback()',
    ]),
    'persona/words.mjs': ('module', [
        'bannedWords : string[]',
    ], [
        'bannedIn(text) : string[]',
    ]),
}

# Rows of groups; each group is (title, fill colour, columns of class names). Groups are placed
# left to right in their row, and each row below the tallest group of the row above.
ROWS = [
    [
        ('Entry point', '#eef2ff', [['Thread'], ['bot.mjs', 'config.mjs']]),
        ('Model', '#fef3c7', [['Bird', 'model/bird.mjs', 'model/codex.mjs']]),
        ('Persona', '#fdf2f8', [
            ['persona/index.mjs', 'persona/words.mjs'],
            ['persona/character.mjs', 'persona/tasks.mjs'],
            ['persona/moods.mjs', 'persona/lines.mjs'],
        ]),
    ],
    [
        ('Database（src/db，one SQLite file per thread）', '#f1f5f9', [
            ['ThreadState'],
            ['CheckinsStore', 'RollCallStore', 'ChatLog', 'MessageBudget', 'CodexBudget'],
            ['GoalsStore', 'ScheduledPostsStore', 'db/schema.mjs'],
        ]),
        ('Features', '#ecfdf5', [
            ['commands.mjs', 'chat.mjs'], ['intent.mjs', 'messages.mjs'],
            ['leaderboard.mjs', 'ids.mjs'], ['goals.mjs', 'time.mjs'],
        ]),
    ],
]

# (source, target, kind, label). kind: compose (filled diamond at the owner), use (dashed arrow),
# create (dashed arrow labelled «create»). A target starting with "group:" is a whole group.
EDGES = [
    ('bot.mjs', 'Thread', 'compose', '1..*'),
    ('Thread', 'ThreadState', 'compose', '1'),
    ('ThreadState', 'CheckinsStore', 'compose', ''),
    ('ThreadState', 'RollCallStore', 'compose', ''),
    ('ThreadState', 'ChatLog', 'compose', ''),
    ('ThreadState', 'MessageBudget', 'compose', ''),
    ('ThreadState', 'CodexBudget', 'compose', ''),
    ('CheckinsStore', 'GoalsStore', 'compose', ''),
    ('CheckinsStore', 'ScheduledPostsStore', 'compose', ''),
    ('CheckinsStore', 'db/schema.mjs', 'use', ''),
    ('model/bird.mjs', 'Bird', 'create', '«create»'),
    ('bot.mjs', 'Bird', 'use', 'bird(task, context)'),
    ('bot.mjs', 'config.mjs', 'use', ''),
    ('Bird', 'persona/index.mjs', 'use', 'instructions'),
    ('model/bird.mjs', 'persona/words.mjs', 'use', 'bannedIn'),
    ('persona/index.mjs', 'persona/character.mjs', 'use', ''),
    ('persona/index.mjs', 'persona/tasks.mjs', 'use', ''),
]


def ports(source, target):
    """Connection points that keep a line in the gaps between boxes: sideways to another column,
    straight up or down within the same column."""
    (sx, sy, sh), (tx, ty, th) = source, target
    if tx > sx:
        return 'exitX=1;exitY=0.5;entryX=0;entryY=0.5;'
    if tx < sx:
        return 'exitX=0;exitY=0.5;entryX=1;entryY=0.5;'
    if ty > sy:
        return 'exitX=0.5;exitY=1;entryX=0.5;entryY=0;'
    return 'exitX=0.5;exitY=0;entryX=0.5;entryY=1;'


def height(name):
    _, fields, methods = CLASSES[name]
    long = sum(1 for line in fields + methods if len(line) > 40)
    rows = len(fields) + len(methods) + long
    return 52 + rows * LINE + 10 * (bool(fields) + bool(methods))


def label(name):
    stereotype, fields, methods = CLASSES[name]
    head = (f'<div style="text-align:center;"><i>«{escape(stereotype)}»</i><br>'
            f'<b style="font-size:13px;">{escape(name)}</b></div>')
    rule = '<hr style="border:none;border-top:1px solid #94a3b8;width:100%;margin:4px 0;">'
    parts = [head]
    if fields:
        parts += [rule, '<br>'.join(f'+ {f}' for f in fields)]
    if methods:
        parts += [rule, '<br>'.join(f'+ {m}' for m in methods)]
    return ''.join(parts)


def main():
    cells, boxes, groups, where = [], {}, {}, {}
    y = 40
    for row in ROWS:
        x, row_h = 40, 0
        for title, fill, columns in row:
            index = len(groups)
            groups[title.split('（')[0]] = f'group{index}'
            group_h = max(sum(height(n) + GAP for n in col) for col in columns) + 40
            group_w = len(columns) * (WIDTH + GAP) + GAP
            cells.append(
                f'<mxCell id="group{index}" value="{escape(title)}" style="rounded=1;arcSize=2;whiteSpace=wrap;html=1;'
                f'fillColor={fill};strokeColor=#94a3b8;dashed=1;verticalAlign=top;align=left;spacingLeft=12;'
                f'spacingTop=6;fontStyle=1;fontSize=15;fontColor=#334155;" vertex="1" parent="1">'
                f'<mxGeometry x="{x}" y="{y}" width="{group_w}" height="{group_h}" as="geometry"/></mxCell>')
            for c, column in enumerate(columns):
                cy = y + 40
                for name in column:
                    cx = x + GAP + c * (WIDTH + GAP)
                    h = height(name)
                    boxes[name] = f'c{len(boxes)}'
                    where[name] = (cx, cy, h)
                    stroke = '#475569' if CLASSES[name][0] == 'module' else '#1e293b'
                    cells.append(
                        f'<mxCell id="{boxes[name]}" value="{escape(label(name))}" style="rounded=0;whiteSpace=wrap;html=1;'
                        f'align=left;verticalAlign=top;spacingLeft=8;spacingRight=8;spacingTop=4;fontFamily=Consolas;'
                        f'fontSize=11;fillColor=#ffffff;strokeColor={stroke};" vertex="1" parent="1">'
                        f'<mxGeometry x="{cx}" y="{cy}" width="{WIDTH}" height="{h}" as="geometry"/></mxCell>')
                    cy += h + GAP
            x += group_w + 40
            row_h = max(row_h, group_h)
        y += row_h + 50
    legend_y = y
    for index, (source, target, kind, text) in enumerate(EDGES):
        if kind == 'compose':
            style = 'endArrow=open;endFill=0;startArrow=diamondThin;startFill=1;startSize=16;endSize=10;strokeColor=#1e293b;strokeWidth=1.5;'
        else:
            style = 'endArrow=open;endFill=0;dashed=1;endSize=10;strokeColor=#64748b;'
        cells.append(
            f'<mxCell id="e{index}" value="{escape(text)}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;'
            f'fontSize=11;labelBackgroundColor=#ffffff;jumpStyle=arc;{style}{ports(where[source], where[target])}" edge="1" parent="1" '
            f'source="{boxes[source]}" target="{groups[target[6:]] if target.startswith('group:') else boxes[target]}"><mxGeometry relative="1" as="geometry"/></mxCell>')
    legend = ('<b>圖例</b><br>◆── 組合（composition）：左邊的物件建立並擁有右邊的物件<br>'
              '- - -&gt; 相依（dependency）：import 或呼叫對方<br>'
              '«module»：ES module，列出它 export 的常數和函式<br>'
              '«openX(…)»：由這個 factory function 建立的物件<br>'
              'bot.mjs 另外 import Features 裡的每個 module（圖上省略這些線）')
    cells.append(
        f'<mxCell id="legend" value="{escape(legend)}" style="rounded=1;whiteSpace=wrap;html=1;align=left;'
        f'verticalAlign=top;spacing=10;fillColor=#ffffff;strokeColor=#94a3b8;fontSize=12;" vertex="1" parent="1">'
        f'<mxGeometry x="40" y="{legend_y}" width="460" height="130" as="geometry"/></mxCell>')
    xml = ('<mxfile host="drawio"><diagram id="classes" name="PUAbird class diagram">'
           '<mxGraphModel dx="1800" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" '
           'arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0"><root><mxCell id="0"/>'
           '<mxCell id="1" parent="0"/>' + ''.join(cells) + '</root></mxGraphModel></diagram></mxfile>\n')
    OUT.write_text(xml, encoding='utf8', newline='\n')
    print('wrote', OUT)


main()
