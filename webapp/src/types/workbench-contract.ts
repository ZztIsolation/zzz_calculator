// 仅由 vue-tsc 核对。更改分区接口时保留操作入口，不能绕过状态联动。
import type { SetupPanel, OptimizerPanel, DiscsPanel } from "@/workbench/workbenchPanels"

// 此文件不由应用加载。即使被误引入，也不执行下面的写操作。
export function checkPanelAccess(setup: SetupPanel, optimizer: OptimizerPanel, discs: DiscsPanel) {
  // @ts-expect-error 结果由计算生成，展示区不可修改。
  setup.activeCalcResult.value!.damage.totalFinalDamage = 0
  // @ts-expect-error 右栏、优化区与方案区共用同一份目标提示。
  optimizer.workbenchObjectiveDisplay.value.panelBadges.atk!.title = "other"
  // @ts-expect-error 优化条件不能改写局外面板。
  optimizer.activeOutOfCombat.value!.panel.atk = 0
  // @ts-expect-error 当前角色异常快照和其他角色一样只读。
  setup.anomalySourceSnapshotForAgent("current")!.agentLevel = 1
  // @ts-expect-error 导入资料不能从队伍弹窗删除。
  setup.teammateSources.value!.discs.splice(0)
  // @ts-expect-error 角色来自会话。
  optimizer.buildScope.value.agentId = "other"
  // @ts-expect-error 账号来自会话。
  discs.accountScope.value.ownerId = "other"
  // @ts-expect-error 必须经由 setFourPieceSets 更新条件来源。
  optimizer.optimizer.fourPieceSetIds.push("other")
  // @ts-expect-error 改盘时还要切换模式并保存。
  discs.selection.manualDriveDiscIdsBySlot["1"] = "other"
  // @ts-expect-error 增益通过草稿提交。
  setup.selection.runtimeInputs["other"] = {}
  // @ts-expect-error 事件参数只能走工作台编辑操作。
  setup.displayedLuminescenceEvent.value!.teammateAttack = 3000
  // @ts-expect-error 目录索引只用于读取。
  discs.directory.catalog!.agentsMap.clear()
  // @ts-expect-error 优化区只展示库存，无权写锁定人。
  optimizer.driveDiscs.value[0]!.reservedForAgentId = "other"
  const restrictions = discs.useRestrictions(() => {}, () => {})
  // @ts-expect-error 通过冲突详情查询到的驱动盘也只能读取。
  restrictions.inventoryById.value.get("other")!.reservedForAgentId = "other"
  // @ts-expect-error 分析输入不能重排正在使用的驱动盘。
  discs.driveDiscAnalysisInput.value!.driveDiscs.reverse()
  // @ts-expect-error 名次由优化器产生。
  discs.topOptimizedResultSchemes.value[0]!.rank = 2
  // @ts-expect-error 优先级解析也不能改写增益。
  discs.priorityResolutionContext.value.runtimeInputs["other"] = {}
}
