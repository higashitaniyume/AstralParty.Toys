using System.Collections.Generic;

namespace AstralParty.Toys.Services.Replay;

/// <summary>
/// 星币锤 / 手电筒 / 美工刀 的攻击力加成计算（与 CombatOddsMod.RelicAtkBonus 同口径，零游戏依赖）。
/// </summary>
public static class ReplayRelicAtkBonus
{
    public const int CoinHammerId = 50043;
    public const int FlashlightId = 50013;
    public const int KnifeBasicId = 50010;
    public const int KnifeSharpId = 50011;

    public const int CoinHammerGoldThreshold = 20;
    public const int CoinHammerGoldPercent = 30;
    public const int FlashlightSalaryPerAtk = 4;

    public readonly record struct Input(
        bool HasCoinHammer,
        bool HasFlashlight,
        bool HasKnifeBasic,
        bool HasKnifeSharp,
        int Gold,
        int CureLayers,
        int SalaryLayers,
        int Hp,
        int MaxHp);

    public sealed record BonusItem(int RelicId, string Name, int Value);

    public sealed record Evaluation(
        int BaseAttack,
        int BonusAttack,
        int TotalAttack,
        IReadOnlyList<BonusItem> Items);

    public static bool IsFullHp(Input input) =>
        input.MaxHp > 0 && input.Hp > 0 && input.Hp >= input.MaxHp;

    public static Evaluation Evaluate(int baseAttack, Input input)
    {
        var items = new List<BonusItem>();
        var bonusSum = 0;

        if (input.HasCoinHammer && input.Gold > CoinHammerGoldThreshold)
        {
            var value = (input.Gold * CoinHammerGoldPercent + 50) / 100;
            if (value > 0)
            {
                items.Add(new BonusItem(CoinHammerId, "星币锤", value));
                bonusSum += value;
            }
        }

        if (input.HasFlashlight && input.SalaryLayers > 0)
        {
            var value = input.SalaryLayers / FlashlightSalaryPerAtk;
            if (value > 0)
            {
                items.Add(new BonusItem(FlashlightId, "手电筒", value));
                bonusSum += value;
            }
        }

        if (IsFullHp(input) && input.CureLayers > 0)
        {
            if (input.HasKnifeBasic)
            {
                items.Add(new BonusItem(KnifeBasicId, "美工刀-初级", input.CureLayers));
                bonusSum += input.CureLayers;
            }
            if (input.HasKnifeSharp)
            {
                items.Add(new BonusItem(KnifeSharpId, "美工刀-锋利", input.CureLayers));
                bonusSum += input.CureLayers;
            }
        }

        return new Evaluation(baseAttack, bonusSum, baseAttack + bonusSum, items);
    }
}
