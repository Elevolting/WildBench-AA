/** Synthetic acceptance data only; these are not published results or real measurements. */
export const fixture={
  "fixture": "M19 independent acceptance data only; no product API and no real runs",
  "version": 1,
  "entrants": {
    "A": {
      "schema": 1,
      "id": "entry-A",
      "displayName": "全部同名",
      "mode": "solo",
      "members": [
        {
          "kind": "model",
          "catalogId": "A",
          "name": "同名组件",
          "provider": "合成",
          "role": "generate",
          "version": "v1",
          "endpoint": "local-A",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    },
    "B": {
      "schema": 1,
      "id": "entry-B",
      "displayName": "全部同名",
      "mode": "solo",
      "members": [
        {
          "kind": "model",
          "catalogId": "B",
          "name": "同名组件",
          "provider": "合成",
          "role": "generate",
          "version": "v1",
          "endpoint": "local-B",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    },
    "H": {
      "schema": 1,
      "id": "entry-H",
      "displayName": "全部同名",
      "mode": "solo",
      "members": [
        {
          "kind": "harness",
          "catalogId": "H",
          "name": "同名组件",
          "provider": "合成",
          "role": "route",
          "version": "v1",
          "endpoint": "local-H",
          "effort": null,
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    },
    "HA": {
      "schema": 1,
      "id": "entry-HA",
      "displayName": "全部同名",
      "mode": "router",
      "members": [
        {
          "kind": "harness",
          "catalogId": "H",
          "name": "同名组件",
          "provider": "合成",
          "role": "route",
          "version": "v1",
          "endpoint": "local-H",
          "effort": null,
          "serviceTier": null,
          "configuration": "实验-甲"
        },
        {
          "kind": "model",
          "catalogId": "A",
          "name": "同名组件",
          "provider": "合成",
          "role": "generate",
          "version": "v1",
          "endpoint": "local-A",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    },
    "HB": {
      "schema": 1,
      "id": "entry-HB",
      "displayName": "全部同名",
      "mode": "router",
      "members": [
        {
          "kind": "harness",
          "catalogId": "H",
          "name": "同名组件",
          "provider": "合成",
          "role": "route",
          "version": "v1",
          "endpoint": "local-H",
          "effort": null,
          "serviceTier": null,
          "configuration": "实验-甲"
        },
        {
          "kind": "model",
          "catalogId": "B",
          "name": "同名组件",
          "provider": "合成",
          "role": "generate",
          "version": "v1",
          "endpoint": "local-B",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    },
    "JA": {
      "schema": 1,
      "id": "entry-JA",
      "displayName": "全部同名",
      "mode": "router",
      "members": [
        {
          "kind": "harness",
          "catalogId": "J",
          "name": "同名组件",
          "provider": "合成",
          "role": "route",
          "version": "v1",
          "endpoint": "local-J",
          "effort": null,
          "serviceTier": null,
          "configuration": "实验-甲"
        },
        {
          "kind": "model",
          "catalogId": "A",
          "name": "同名组件",
          "provider": "合成",
          "role": "generate",
          "version": "v1",
          "endpoint": "local-A",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    },
    "HAlo": {
      "schema": 1,
      "id": "entry-HAlo",
      "displayName": "全部同名",
      "mode": "router",
      "members": [
        {
          "kind": "harness",
          "catalogId": "H",
          "name": "同名组件",
          "provider": "合成",
          "role": "route",
          "version": "v1",
          "endpoint": "local-H",
          "effort": null,
          "serviceTier": null,
          "configuration": "实验-甲"
        },
        {
          "kind": "model",
          "catalogId": "A",
          "name": "同名组件",
          "provider": "合成",
          "role": "generate",
          "version": "v1",
          "endpoint": "local-A",
          "effort": "low",
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    },
    "H2A": {
      "schema": 1,
      "id": "entry-H2A",
      "displayName": "全部同名",
      "mode": "router",
      "members": [
        {
          "kind": "harness",
          "catalogId": "H",
          "name": "同名组件",
          "provider": "合成",
          "role": "route",
          "version": "v2",
          "endpoint": "local-H",
          "effort": null,
          "serviceTier": null,
          "configuration": "实验-甲"
        },
        {
          "kind": "model",
          "catalogId": "A",
          "name": "同名组件",
          "provider": "合成",
          "role": "generate",
          "version": "v1",
          "endpoint": "local-A",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    },
    "HAp": {
      "schema": 1,
      "id": "entry-HAp",
      "displayName": "全部同名",
      "mode": "parallel",
      "members": [
        {
          "kind": "harness",
          "catalogId": "H",
          "name": "同名组件",
          "provider": "合成",
          "role": "peer",
          "version": "v1",
          "endpoint": "local-H",
          "effort": null,
          "serviceTier": null,
          "configuration": "实验-甲"
        },
        {
          "kind": "model",
          "catalogId": "A",
          "name": "同名组件",
          "provider": "合成",
          "role": "peer",
          "version": "v1",
          "endpoint": "local-A",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    },
    "AB": {
      "schema": 1,
      "id": "entry-AB",
      "displayName": "全部同名",
      "mode": "sequence",
      "members": [
        {
          "kind": "model",
          "catalogId": "A",
          "name": "同名组件",
          "provider": "合成",
          "role": "generate",
          "version": "v1",
          "endpoint": "local-A",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        },
        {
          "kind": "model",
          "catalogId": "B",
          "name": "同名组件",
          "provider": "合成",
          "role": "review",
          "version": "v1",
          "endpoint": "local-B",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    },
    "BA": {
      "schema": 1,
      "id": "entry-BA",
      "displayName": "全部同名",
      "mode": "sequence",
      "members": [
        {
          "kind": "model",
          "catalogId": "B",
          "name": "同名组件",
          "provider": "合成",
          "role": "generate",
          "version": "v1",
          "endpoint": "local-B",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        },
        {
          "kind": "model",
          "catalogId": "A",
          "name": "同名组件",
          "provider": "合成",
          "role": "review",
          "version": "v1",
          "endpoint": "local-A",
          "effort": "max",
          "serviceTier": null,
          "configuration": "实验-甲"
        }
      ]
    }
  },
  "assays": {
    "P": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "complete",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "正确率",
      "unit": "%",
      "better": "higher",
      "aggregation": "按题等权宏平均",
      "protocol": "隔离协议1"
    },
    "split": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "lite",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "正确率",
      "unit": "%",
      "better": "higher",
      "aggregation": "按题等权宏平均",
      "protocol": "隔离协议1"
    },
    "version": {
      "benchmark": "合成基准",
      "version": "2",
      "split": "complete",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "正确率",
      "unit": "%",
      "better": "higher",
      "aggregation": "按题等权宏平均",
      "protocol": "隔离协议1"
    },
    "unit": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "complete",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "正确率",
      "unit": "fraction",
      "better": "higher",
      "aggregation": "按题等权宏平均",
      "protocol": "隔离协议1"
    },
    "tasks": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "complete",
      "taskSet": "tasks:041–080",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "正确率",
      "unit": "%",
      "better": "higher",
      "aggregation": "按题等权宏平均",
      "protocol": "隔离协议1"
    },
    "samples": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "complete",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-02",
      "sampleCount": 40,
      "metric": "正确率",
      "unit": "%",
      "better": "higher",
      "aggregation": "按题等权宏平均",
      "protocol": "隔离协议1"
    },
    "avg": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "complete",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "正确率",
      "unit": "%",
      "better": "higher",
      "aggregation": "按样本微平均",
      "protocol": "隔离协议1"
    },
    "lower": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "complete",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "正确率",
      "unit": "%",
      "better": "lower",
      "aggregation": "按题等权宏平均",
      "protocol": "隔离协议1"
    },
    "C": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "complete",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "调用成本",
      "unit": "USD/task",
      "better": "lower",
      "aggregation": "各任务实付调用总额的均值",
      "protocol": "隔离协议1"
    },
    "T": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "complete",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "总耗时",
      "unit": "ms/task",
      "better": "lower",
      "aggregation": "从任务开始到最终响应的均值",
      "protocol": "隔离协议1"
    },
    "E": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "complete",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "调用成本",
      "unit": "EUR/task",
      "better": "lower",
      "aggregation": "各任务实付调用总额的均值",
      "protocol": "隔离协议1"
    },
    "Ctoken": {
      "benchmark": "合成基准",
      "version": "1",
      "split": "complete",
      "taskSet": "tasks:001–040",
      "samples": "ids:set-01",
      "sampleCount": 40,
      "metric": "调用成本",
      "unit": "USD/1M tokens",
      "better": "lower",
      "aggregation": "各任务实付调用总额的均值",
      "protocol": "隔离协议1"
    }
  },
  "runs": [
    {
      "run": "a0",
      "entry": "A",
      "assay": "P",
      "value": 0,
      "state": "measured",
      "source": {
        "id": "evidence-a0",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-A",
      "recipe": "[1,\"solo\",[[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "b22",
      "entry": "B",
      "assay": "P",
      "value": 22,
      "state": "measured",
      "source": {
        "id": "evidence-b22",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-B",
      "recipe": "[1,\"solo\",[[\"model\",\"B\",\"generate\",\"v1\",\"local-B\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha17",
      "entry": "HA",
      "assay": "P",
      "value": 17,
      "state": "measured",
      "source": {
        "id": "evidence-ha17",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha15",
      "entry": "HA",
      "assay": "P",
      "value": 15,
      "state": "measured",
      "source": {
        "id": "evidence-ha15",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "hb0",
      "entry": "HB",
      "assay": "P",
      "value": 0,
      "state": "measured",
      "source": {
        "id": "evidence-hb0",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HB",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"B\",\"generate\",\"v1\",\"local-B\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ja13",
      "entry": "JA",
      "assay": "P",
      "value": 13,
      "state": "measured",
      "source": {
        "id": "evidence-ja13",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-JA",
      "recipe": "[1,\"router\",[[\"harness\",\"J\",\"route\",\"v1\",\"local-J\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ab40",
      "entry": "AB",
      "assay": "P",
      "value": 40,
      "state": "measured",
      "source": {
        "id": "evidence-ab40",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-AB",
      "recipe": "[1,\"sequence\",[[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"],[\"model\",\"B\",\"review\",\"v1\",\"local-B\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ba3",
      "entry": "BA",
      "assay": "P",
      "value": 3,
      "state": "measured",
      "source": {
        "id": "evidence-ba3",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-BA",
      "recipe": "[1,\"sequence\",[[\"model\",\"B\",\"generate\",\"v1\",\"local-B\",\"max\",null,\"实验-甲\"],[\"model\",\"A\",\"review\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-missing",
      "entry": "HAlo",
      "assay": "P",
      "value": null,
      "state": "missing",
      "source": {
        "id": "evidence-ha-missing",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HAlo",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"low\",null,\"实验-甲\"]]]"
    },
    {
      "run": "h-ne",
      "entry": "H",
      "assay": "P",
      "value": null,
      "state": "not-entered",
      "source": {
        "id": "evidence-h-ne",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-H",
      "recipe": "[1,\"solo\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-split",
      "entry": "HA",
      "assay": "split",
      "value": 17,
      "state": "measured",
      "source": {
        "id": "evidence-ha-split",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-version",
      "entry": "HA",
      "assay": "version",
      "value": 17,
      "state": "measured",
      "source": {
        "id": "evidence-ha-version",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-unit",
      "entry": "HA",
      "assay": "unit",
      "value": 0.17,
      "state": "measured",
      "source": {
        "id": "evidence-ha-unit",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-tasks",
      "entry": "HA",
      "assay": "tasks",
      "value": 17,
      "state": "measured",
      "source": {
        "id": "evidence-ha-tasks",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-samples",
      "entry": "HA",
      "assay": "samples",
      "value": 17,
      "state": "measured",
      "source": {
        "id": "evidence-ha-samples",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-avg",
      "entry": "HA",
      "assay": "avg",
      "value": 17,
      "state": "measured",
      "source": {
        "id": "evidence-ha-avg",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-lower",
      "entry": "HA",
      "assay": "lower",
      "value": 17,
      "state": "measured",
      "source": {
        "id": "evidence-ha-lower",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "a-cost",
      "entry": "A",
      "assay": "C",
      "value": 4,
      "state": "measured",
      "source": {
        "id": "evidence-a-cost",
        "url": "https://example.invalid/simulated-same-source"
      },
      "coverage": "all-actual-calls",
      "participantId": "entry-A",
      "recipe": "[1,\"solo\",[[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-cost",
      "entry": "HA",
      "assay": "C",
      "value": 3,
      "state": "measured",
      "source": {
        "id": "evidence-ha-cost",
        "url": "https://example.invalid/simulated-same-source"
      },
      "coverage": "all-actual-calls",
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-partial",
      "entry": "HA",
      "assay": "C",
      "value": 1,
      "state": "measured",
      "source": {
        "id": "evidence-ha-partial",
        "url": "https://example.invalid/simulated-same-source"
      },
      "coverage": "one-stage-only",
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "a-time",
      "entry": "A",
      "assay": "T",
      "value": 12,
      "state": "measured",
      "source": {
        "id": "evidence-a-time",
        "url": "https://example.invalid/simulated-same-source"
      },
      "window": "end-to-end",
      "participantId": "entry-A",
      "recipe": "[1,\"solo\",[[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-time",
      "entry": "HA",
      "assay": "T",
      "value": 15,
      "state": "measured",
      "source": {
        "id": "evidence-ha-time",
        "url": "https://example.invalid/simulated-same-source"
      },
      "window": "end-to-end",
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-steps",
      "entry": "HA",
      "assay": "T",
      "value": 6,
      "state": "measured",
      "source": {
        "id": "evidence-ha-steps",
        "url": "https://example.invalid/simulated-same-source"
      },
      "window": "sum-of-stage-times",
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-currency",
      "entry": "HA",
      "assay": "E",
      "value": 3,
      "state": "measured",
      "source": {
        "id": "evidence-ha-currency",
        "url": "https://example.invalid/simulated-same-source"
      },
      "coverage": "all-actual-calls",
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-denom",
      "entry": "HA",
      "assay": "Ctoken",
      "value": 3,
      "state": "measured",
      "source": {
        "id": "evidence-ha-denom",
        "url": "https://example.invalid/simulated-same-source"
      },
      "coverage": "all-actual-calls",
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"max\",null,\"实验-甲\"]]]"
    },
    {
      "run": "ha-stale",
      "entry": "HA",
      "assay": "P",
      "value": 17,
      "state": "measured",
      "source": {
        "id": "evidence-ha-stale",
        "url": "https://example.invalid/simulated-same-source"
      },
      "participantId": "entry-HA",
      "recipe": "[1,\"router\",[[\"harness\",\"H\",\"route\",\"v1\",\"local-H\",null,null,\"实验-甲\"],[\"model\",\"A\",\"generate\",\"v1\",\"local-A\",\"low\",null,\"实验-甲\"]]]"
    }
  ],
  "gold": {
    "fixed": [
      {
        "anchor": "HA",
        "side": "harness",
        "slot": 0,
        "eligible": [
          "HA",
          "HB",
          "HAlo"
        ]
      },
      {
        "anchor": "HA",
        "side": "model",
        "slot": 1,
        "eligible": [
          "HA",
          "JA",
          "H2A"
        ]
      }
    ],
    "gains": [
      {
        "base": "a0",
        "combo": "ha17",
        "delta": 17,
        "unit": "百分点",
        "judgement": "better",
        "relative": null
      },
      {
        "base": "a0",
        "combo": "ha15",
        "delta": 15,
        "unit": "百分点",
        "judgement": "better",
        "relative": null
      },
      {
        "base": "b22",
        "combo": "hb0",
        "delta": -22,
        "unit": "百分点",
        "judgement": "worse"
      },
      {
        "base": "a0",
        "combo": "ja13",
        "delta": 13,
        "unit": "百分点",
        "judgement": "better",
        "relative": null
      },
      {
        "base": "a0",
        "combo": "ab40",
        "delta": 40,
        "unit": "百分点",
        "judgement": "better",
        "relative": null
      },
      {
        "base": "a0",
        "combo": "ba3",
        "delta": 3,
        "unit": "百分点",
        "judgement": "better",
        "relative": null
      },
      {
        "base": "a-cost",
        "combo": "ha-cost",
        "delta": -1,
        "unit": "USD/task",
        "judgement": "better"
      },
      {
        "base": "a-time",
        "combo": "ha-time",
        "delta": 3,
        "unit": "ms/task",
        "judgement": "worse"
      }
    ],
    "blocked": [
      {
        "base": "a0",
        "combo": "ha-split",
        "reason": "assay:split"
      },
      {
        "base": "a0",
        "combo": "ha-version",
        "reason": "assay:version"
      },
      {
        "base": "a0",
        "combo": "ha-unit",
        "reason": "assay:unit"
      },
      {
        "base": "a0",
        "combo": "ha-tasks",
        "reason": "assay:tasks"
      },
      {
        "base": "a0",
        "combo": "ha-samples",
        "reason": "assay:samples"
      },
      {
        "base": "a0",
        "combo": "ha-avg",
        "reason": "assay:avg"
      },
      {
        "base": "a0",
        "combo": "ha-lower",
        "reason": "assay:lower"
      },
      {
        "base": "a0",
        "combo": "ha-missing",
        "reason": "missing"
      },
      {
        "base": "h-ne",
        "combo": "ha17",
        "reason": "not-entered"
      },
      {
        "base": "a-cost",
        "combo": "ha-partial",
        "reason": "incomplete-actual-cost"
      },
      {
        "base": "a-time",
        "combo": "ha-steps",
        "reason": "not-end-to-end"
      },
      {
        "base": "a0",
        "selection": {
          "entry": "HA",
          "assay": "P"
        },
        "reason": "explicit-run-required",
        "candidates": [
          "ha15",
          "ha17"
        ]
      },
      {
        "base": "a-cost",
        "combo": "ha-currency",
        "reason": "assay:unit"
      },
      {
        "base": "a-cost",
        "combo": "ha-denom",
        "reason": "assay:unit"
      },
      {
        "base": "a0",
        "combo": "ha-stale",
        "reason": "unbound-recipe"
      }
    ],
    "historical": {
      "sourceOnlyChangesNoAssayProof": true,
      "sameURLNotProof": true,
      "ordinaryPK": [
        "A",
        "B"
      ],
      "cooperationConfigurations": [
        "AB",
        "BA"
      ],
      "stableDifferent": true
    }
  },
  "notes": [
    "fixed compares recipe slots, roles and mode; do not substitute matching display names. HAlo is eligible when Harness fixed but is not fixed model A(max). H2A is eligible when model A fixed, not when H(v1) fixed.",
    "gains are whole-configuration observed deltas, never attribution to an individual role; fixing or selecting one variable is not proof of causal contribution.",
    "runs are synthetic provenance only; exact run selection and both frozen recipe bindings required. No relative gain for zero baseline."
  ]
} as const;
