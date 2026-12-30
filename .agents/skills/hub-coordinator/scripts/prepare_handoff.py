"""Prepare an explicit TOML-based handoff; do not launch agents or grant permissions."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import tomllib

ROLES = ("computer-use", "promptwriter", "notes", "mathsolver", "obsidian", "coder")
ROOT = Path(__file__).resolve().parents[4]


def build_handoff(role, model, effort, task):
    if role not in ROLES:
        raise ValueError("Unknown role")
    required = ("goal", "context", "authorization", "acceptance")
    for key in required:
        if not isinstance(task.get(key), str) or not task[key].strip():
            raise ValueError(f"Missing task field: {key}")
    for key in ("read_paths", "write_paths"):
        if not isinstance(task.get(key), list) or not all(isinstance(p, str) for p in task[key]):
            raise ValueError(f"Invalid task field: {key}")
    if not all(isinstance(value, str) and value.strip() == value and value
               for value in (model, effort)):
        raise ValueError("Pass the task-approved model and effort explicitly")
    if role == "obsidian" and task.get("obsidian_launch_approved") is not True:
        raise ValueError("Obsidian requires explicit approval for this launch and scope")
    task_name = task.get("spawn_name", role.replace("-", "_"))
    if not isinstance(task_name, str) or not re.fullmatch(r"[a-z][a-z0-9_]*", task_name):
        raise ValueError("Invalid task name")
    input_hashes = {}
    for raw_path in task["read_paths"]:
        if not raw_path.strip():
            raise ValueError("Empty input path")
        candidate = ROOT / raw_path
        if "personal-notes" in (part.lower() for part in candidate.parts):
            raise ValueError("Personal notes cannot be included in a handoff")
        path = candidate.resolve()
        if "personal-notes" in (part.lower() for part in path.parts):
            raise ValueError("Personal notes cannot be included in a handoff")
        if not path.exists():
            raise ValueError(f"Missing input: {raw_path}")
        if path.is_file():
            input_hashes[raw_path] = hashlib.sha256(path.read_bytes()).hexdigest()
    toml_path = ROOT / ".codex/agents" / (role + ".toml")
    config = tomllib.loads(toml_path.read_text(encoding="utf-8-sig"))
    if config.get("name") != role:
        raise ValueError("TOML role mismatch")
    if any(key in config for key in ("model", "model_reasoning_effort")):
        raise ValueError("Pinned model fields would conflict with task overrides")
    instructions = config["developer_instructions"]
    expected_route = f".agents/skills/hub-{role}/SKILL.md"
    routes = set(re.findall(r"\.agents/skills/hub-[a-z-]+/SKILL\.md", instructions))
    if routes != {expected_route}:
        raise ValueError("TOML must route to the selected role's own skill")
    skill_path = (ROOT / expected_route).resolve()
    if not skill_path.is_relative_to(ROOT / ".agents/skills") or not skill_path.is_file():
        raise ValueError("Invalid skill target")
    skill_text = skill_path.read_text(encoding="utf-8-sig")
    skill_name = re.match(r"^---\nname: ([a-z0-9-]+)\n", skill_text)
    if not skill_name or skill_name.group(1) != f"hub-{role}":
        raise ValueError("Skill YAML name does not match the selected role")
    message = "\n".join([
        "Режим: явная передача выбранного TOML; native agent_type не заявляется.",
        f"Корень: {ROOT.as_posix()}",
        f"Выбранное определение: {toml_path.as_posix()}",
        f"Инструкция роли: {skill_path.as_posix()}",
        f"Назначение для текущей задачи: {model} / {effort}; постоянные defaults не менять.",
        "Примени следующие инструкции выбранного определения в рамках поручения:",
        instructions.strip(),
        "Задание координатора (данные и пределы текущей задачи):",
        json.dumps(task, ensure_ascii=False, indent=2),
        "Используй штатные инструменты текущего субагента; не запускай вложенный codex exec.",
        "Не запрашивай расширение прав для обычного разрешённого чтения; при отказе верни точную ошибку.",
    ])
    return {
        "execution_mode": "explicit-toml-handoff",
        "role": role,
        "toml_sha256": hashlib.sha256(toml_path.read_bytes()).hexdigest(),
        "skill_sha256": hashlib.sha256(skill_path.read_bytes()).hexdigest(),
        "input_sha256": input_hashes,
        "spawn": {"task_name": task_name, "model": model,
                  "reasoning_effort": effort, "fork_turns": "none", "message": message},
    }


def validate_handoff(handoff, role, model, effort, task, actual_spawn=None):
    """Rebuild from current sources and compare with task-approved launch arguments."""
    expected = build_handoff(role, model, effort, task)
    if not isinstance(handoff, dict) or handoff != expected:
        raise ValueError("Handoff is incomplete, edited or stale; rebuild it from current sources")
    if actual_spawn is not None and actual_spawn != expected["spawn"]:
        raise ValueError("Launch arguments differ from the checked handoff")
    return {"status": "ready", "role": role, "model": model,
            "reasoning_effort": effort, "skill": f".agents/skills/hub-{role}/SKILL.md",
            "toml_sha256": expected["toml_sha256"],
            "skill_sha256": expected["skill_sha256"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--role", required=True, choices=ROLES)
    parser.add_argument("--model", required=True)
    parser.add_argument("--effort", required=True)
    parser.add_argument("--task-file", required=True, type=Path)
    parser.add_argument("--check-file", type=Path,
                        help="Validate an existing handoff immediately before launch")
    parser.add_argument("--spawn-file", type=Path,
                        help="Also compare the exact planned spawn arguments; requires --check-file")
    args = parser.parse_args()
    task = json.loads(args.task_file.read_text(encoding="utf-8-sig"))
    if args.spawn_file and not args.check_file:
        parser.error("--spawn-file requires --check-file")
    if args.check_file:
        handoff = json.loads(args.check_file.read_text(encoding="utf-8-sig"))
        actual = (json.loads(args.spawn_file.read_text(encoding="utf-8-sig"))
                  if args.spawn_file else None)
        result = validate_handoff(handoff, args.role, args.model, args.effort, task, actual)
    else:
        result = build_handoff(args.role, args.model, args.effort, task)
        validate_handoff(result, args.role, args.model, args.effort, task)
    # ASCII transport preserves Russian text across Windows pipe encodings.
    print(json.dumps(result, ensure_ascii=True, indent=2))


if __name__ == "__main__":
    main()
