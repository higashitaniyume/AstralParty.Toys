namespace AstralParty.Toys.Services.Game;

/// <summary>外部 API 保持不变。相同语言和内容复用现有快照，更新只在整份配表解析成功后生效。</summary>
public sealed class ConfigCatalog
{
    private readonly GameProtocolContext _protocol;
    private readonly string _dataDirectory;
    private readonly object _reloadGate = new();
    private volatile ConfigSnapshot _snapshot;

    public ConfigCatalog(GameProtocolContext protocol, string dataDirectory, string language = AppLanguage.SimplifiedChinese)
    {
        _protocol = protocol;
        _dataDirectory = dataDirectory;
        _snapshot = new ConfigSnapshot(protocol, dataDirectory, language);
    }

    public void Reload(string? language = null)
    {
        lock (_reloadGate)
        {
            var current = _snapshot;
            var target = string.IsNullOrWhiteSpace(language) ? current.Language : AppLanguage.Normalize(language);
            if (target == current.Language && current.IsCurrent()) return;
            _snapshot = new ConfigSnapshot(_protocol, _dataDirectory, target);
        }
    }

    public string Language => _snapshot.Language;
    public string UnknownCharacter => _snapshot.UnknownCharacter;
    public string Character(int id) => _snapshot.Character(id);
    public string CharacterNick(int id) => _snapshot.CharacterNick(id);
    public string UnknownMap => _snapshot.UnknownMap;
    public string Map(int id) => _snapshot.Map(id);
    public string UnknownMonster => _snapshot.UnknownMonster;
    public string Monster(int id) => _snapshot.Monster(id);
    public string Item(int id) => _snapshot.Item(id);
    public string Card(int id) => _snapshot.Card(id);
    public (string Name, string Description) EventDetail(int id) => _snapshot.EventDetail(id);
    public string Skill(int id) => _snapshot.Skill(id);
    public (string Name, string Description) SkillDetail(int id) => _snapshot.SkillDetail(id);
    public string Buff(int id) => _snapshot.Buff(id);
    public (string Name, string Description, string Icon) BuffDetail(int id) => _snapshot.BuffDetail(id);
    public string Land(int landType) => _snapshot.Land(landType);
    public (string Name, string Description, string Icon) LandDetail(int landType) => _snapshot.LandDetail(landType);
    public string Achievement(int id) => _snapshot.Achievement(id);
    public int PlayerLevelNeedExp(int level) => _snapshot.PlayerLevelNeedExp(level);
    public string Relic(int id) => _snapshot.Relic(id);
    public string RelicQuality(int id) => _snapshot.RelicQuality(id);
    public string[] CardAssets(int id) => _snapshot.CardAssets(id);
    public string[] CharacterAssets(int id) => _snapshot.CharacterAssets(id);
    public string[] MapAssets(int id) => _snapshot.MapAssets(id);
    public string[] MonsterAssets(int id) => _snapshot.MonsterAssets(id);
    public string[] RelicAssets(int id) => _snapshot.RelicAssets(id);
    public bool IsBossMonster(int id) => _snapshot.IsBossMonster(id);
    public IEnumerable<int> CharacterIds => _snapshot.CharacterIds;
    public IEnumerable<int> MapIds => _snapshot.MapIds;
    public IEnumerable<int> MonsterIds => _snapshot.MonsterIds;
    public IEnumerable<int> RelicIds => _snapshot.RelicIds;
    public IEnumerable<int> ItemIds => _snapshot.ItemIds;
    public IEnumerable<int> CardIds => _snapshot.CardIds;
    public IEnumerable<string> CardAssetKeys => _snapshot.CardAssetKeys;
}
