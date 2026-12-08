using System.Collections.Generic;

namespace AstralParty.Toys.Services.Replay;

public sealed partial class ReplayAnalyzer
{
    private static readonly IReadOnlyDictionary<int, (string Name, string Key)> ActionNames =
        new Dictionary<int, (string, string)>
        {
            [5021] = ("移动掷骰", "dice"),
            [5027] = ("棋盘移动", "move"),
            [5029] = ("PVP 商店", "shop"),
            [5033] = ("追击选择", "monster"),
            [5035] = ("战斗出牌", "card"),
            [5037] = ("战斗掷骰", "dice"),
            [5039] = ("防御选择", "battle"),
            [5041] = ("抽奖地块", "event"),
            [5043] = ("再动一次", "move"),
            [5047] = ("发起交战", "battle"),
            [5049] = ("摇星币地块", "gold"),
            [5053] = ("地图事件", "event"),
            [5055] = ("行动出牌", "card"),
            [5059] = ("炸弹掷骰", "dice"),
            [5063] = ("炮台指定目标", "battle"),
            [5067] = ("遥控骰点", "dice"),
            [5069] = ("占卜地块", "event"),
            [5071] = ("命运地块", "event"),
            [5073] = ("快捷响应出牌", "card"),
            [5075] = ("弃牌选择", "card"),
            [5077] = ("补给站停走", "move"),
            [5081] = ("博弈地块", "event"),
            [5083] = ("博弈掷骰", "dice"),
            [5093] = ("医院恢复", "heal"),
            [5211] = ("筹码三选一", "relic"),
            [5213] = ("怪物追击", "monster"),
            [5215] = ("PVE 商店", "shop"),
            [5233] = ("救援倒地队友", "heal"),
            [5249] = ("筹码地块", "relic"),
            [5259] = ("机关选择", "event"),
            [5309] = ("协助投票", "event"),
            [5313] = ("剧情对话", "event"),
            [5317] = ("技能事件二选一", "skill"),
            [5323] = ("流浪商人", "shop"),
            [5377] = ("回合奖励选卡", "card"),
            [5399] = ("植物建筑商店", "shop"),
            [5401] = ("植物建筑选卡", "card"),
            [5403] = ("选牌弹窗", "card"),
            [5413] = ("筹码争夺", "relic"),
            [5415] = ("筹码争夺选择", "relic"),
            [5417] = ("筹码争夺对决", "relic")
        };
}
