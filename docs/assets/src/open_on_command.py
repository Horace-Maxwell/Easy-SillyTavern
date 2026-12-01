"""让录屏一打开就是「命令已经敲好」的画面：把提示符和整条命令并进第一帧，停 1.2 秒再回车。再跑一次结果不变。

不自动播放 GIF 的地方（有些手机客户端、静态截图）只显示第一帧，空的终端看起来像一块黑框。

    python3 open_on_command.py install-mac.cast
"""
import json
import sys

path = sys.argv[1]
lines = open(path, encoding='utf-8').read().splitlines()
head, events = lines[0], [json.loads(line) for line in lines[1:]]
# 安装器的第一行输出是设置窗口标题的转义序列，在它之前都是提示符和敲进去的命令
k = next(i for i, e in enumerate(events) if '\x1b]0;' in e[2])
typed = ''.join(e[2] for e in events[:k])
newline = typed[len(typed.rstrip('\r\n')):]
first = [[0.0, 'o', typed[:len(typed) - len(newline)]], [1.2, 'o', newline]]
with open(path, 'w', encoding='utf-8') as f:
    f.write('\n'.join([head] + [json.dumps(e, ensure_ascii=False) for e in first + events[k:]]) + '\n')
