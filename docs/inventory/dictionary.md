# 库存域字段字典

共 15 个候选实体，142 个字段（含各表主键）。一期 11 个，二期 4 个。表名为逻辑设计，尚未建表。

## 字段约定

SQLite / D1 类型。PK 为主键，FK 为外键，U 表示唯一约束。默认无隐式业务值，未标可空的字段必须提供。必填文本去首尾空白后非空。所有关联默认禁止级联删除。时间为 UTC Unix 毫秒，界面按北京时间呈现，有效期采用左闭右开区间。JSON 须校验结构和版本。

Q4 为 INTEGER，原数量乘 10,000 存储，展示时除以 10,000。例 0.2001 米存为 2001。禁止丢失精度，超过四位或计算超过安全整数范围时阻断并评审。编码始终为 TEXT。枚举由应用白名单与数据库约束共同校验。字段的可空条件优先于通用规则。

来源原文保留，审核和审批记录必须可追溯。主数据代码在被引用后不可直接重用。org 与 party 按账套一致，仓库、物料和导入范围必须属于同一组织上下文。审计账号不跨库关联 users 表，应用保存当时的用户名和身份快照。

## 一期　主数据、库存、核实与审计

### org　库存组织

同一账套的一家库存组织。

U(books,code)；名称仅用于匹配候选

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|books|TEXT|必填|—|账套稳定标识|
|code|TEXT|必填|—|组织编码或受控临时代码|
|name|TEXT|必填|—|库存组织名称|
|state|TEXT|必填|—|已确认/待映射/停用|

### warehouse　仓库

一个组织下的一个仓库。

U(org_id,code)；同名跨组织分开

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|org_id|TEXT|必填|FK → org.id|所属库存组织|
|code|TEXT|必填|—|仓库编码或受控临时代码|
|name|TEXT|必填|—|当前仓名|
|kind|TEXT|必填|—|原料/成品/车间/线边/三方/隔离/其他|
|state|TEXT|必填|—|待映射/启用/停用|

### material　组织物料

一个库存组织内的一个物料编码。

U(org_id,sku)；主单位改变须复核

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|org_id|TEXT|必填|FK → org.id|所属库存组织|
|sku|TEXT|必填|—|原始编码，保留前导零与大小写|
|name|TEXT|必填|—|当前物料名称|
|spec|TEXT|可空|—|当前规格型号|
|base_unit|TEXT|必填|—|主单位原码|
|revision|TEXT|可空|—|已确认工程版本，禁止从规格推断|
|state|TEXT|必填|—|待映射/启用/停用|

### party　业务主体

账套、主体类型、编码对应一个货主或保管者。

U(books,kind,code)；同一主体可兼任两种角色

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|books|TEXT|必填|—|账套稳定标识|
|kind|TEXT|必填|—|业务组织/客户/供应商/其他受控类型|
|code|TEXT|必填|—|主体编码，保留字母和前导零|
|name|TEXT|必填|—|主体名称|
|state|TEXT|必填|—|待映射/启用/停用|

### stock_key　仓库物料

一个仓库中的一种组织物料，作为旧台账对应点。

U(warehouse_id,material_id)；两者须同组织

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|warehouse_id|TEXT|必填|FK → warehouse.id|所属仓库|
|material_id|TEXT|必填|FK → material.id|组织物料|
|lead_days|INTEGER|必填|—|采购周期，0至3650天|
|legacy_key|TEXT|可空|—|旧仓名与编码的可逆映射，冲突需人工消歧|
|state|TEXT|必填|—|待核对/启用/冻结|

### ingest　导入批次

一次有确定范围的来源快照或校正版本。

U(token)；索引(scope_hash,as_of,state)

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|token|TEXT|必填|—|来源、账套、范围、模式、时点与内容摘要的幂等键|
|source|TEXT|必填|—|EXCEL/API/LEGACY|
|books|TEXT|必填|—|账套标识|
|scope_json|TEXT · JSON|必填|—|组织仓库清单、筛选条件及分页完成证明|
|scope_hash|TEXT|必填|—|规范范围摘要|
|mode|TEXT|必填|—|PARTIAL_KEYS/FULL_WAREHOUSE/REFERENCE|
|as_of|INTEGER · 时间|必填|—|来源快照时点|
|received_at|INTEGER · 时间|必填|—|服务端接收时点|
|actor|TEXT|必填|—|导入账号或服务身份|
|file_name|TEXT|可空|—|文件名或接口请求编号|
|digest|TEXT|必填|—|原始内容SHA256|
|parser|TEXT|必填|—|解析器和字段映射版本|
|rows_n|INTEGER|必填|—|明细行数，不含合计|
|totals_json|TEXT · JSON|必填|—|按组织仓库单位的双数量校验及原表合计|
|state|TEXT|必填|—|暂存/待核对/已发布/失败/撤回|
|reason|TEXT|可空|—|失败、撤回或更正原因|
|corrects_id|TEXT|可空|FK → ingest.id|同时点授权修正的原批次|
|published_at|INTEGER · 时间|可空|—|成功发布时点|

### stock_set　库存版本

一批次内某仓物的完整明细集合，允许显式空集。

U(load_id,key_id)；U(id,key_id)、U(id,load_id)供组合引用

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|load_id|TEXT|必填|FK → ingest.id|导入批次|
|key_id|TEXT|必填|FK → stock_key.id|仓库物料|
|coverage|TEXT|必填|—|完整明细/确认零结存/仅参考|
|fingerprint|TEXT|必填|—|去顺序保留重复次数的明细摘要|
|review_state|TEXT|必填|—|通过/待核查/拒绝|
|row_count|INTEGER|必填|—|实际明细行数，非负|

### stock_line　来源明细

一条来自文件或接口的库存记录，永久保留行身份。

U(load_id,source_row)；(set_id,load_id)组合引用stock_set

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|load_id|TEXT|必填|FK → ingest.id|导入批次|
|set_id|TEXT|必填|FK → stock_set.id|所属库存版本|
|source_row|TEXT|必填|—|工作表名加物理行号或接口页号加行号|
|external_id|TEXT|可空|—|API稳定分录键，只有来源保证唯一时使用|
|owner_id|TEXT|必填|FK → party.id|货主|
|keeper_id|TEXT|必填|FK → party.id|保管者|
|lot|TEXT|可空|—|批号原文，空值保留|
|status|TEXT|必填|—|金蝶库存状态原值|
|unit|TEXT|必填|—|库存主单位|
|on_hand|INTEGER · Q4|必填|—|库存量，非负|
|available|INTEGER · Q4|必填|—|金蝶可用量，0至库存量|
|raw_json|TEXT · JSON|必填|—|原始16列及接口扩展维度，保留空值|
|flags_json|TEXT · JSON|必填|—|重复候选、空批号、缺维度等标记|

### active_stock　当前指针

每仓物至多一个已发布版本。

U(key_id)；(set_id,key_id)组合引用stock_set；缺行表示未知

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|key_id|TEXT|必填|FK → stock_key.id|仓库物料|
|set_id|TEXT|必填|FK → stock_set.id|当前版本|
|generation|INTEGER|必填|—|乐观锁，从1递增，回退也递增|
|changed_at|INTEGER · 时间|必填|—|切换时点|

### verification　库存核实

按快照行记录一次实物核实或隔离决定。

U(line_id,seq)；取最大序号，旧版本不得继承

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|line_id|TEXT|必填|FK → stock_line.id|被核实的来源行|
|seq|INTEGER|必填|—|行内递增序号|
|counted|INTEGER · Q4|可空|—|核实实物数量，未点数时为空|
|state|TEXT|必填|—|确认/隔离/撤销|
|basis|TEXT|必填|—|盘点单或异常单号|
|actor|TEXT|必填|—|核实人|
|checked_at|INTEGER · 时间|必填|—|核实时间|

### audit　操作审计

一次业务操作的审计记录，只追加。

U(request_id,seq)；索引(object_type,object_id,at)

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|request_id|TEXT|必填|—|请求追踪号|
|seq|INTEGER|必填|—|请求内事件序号|
|actor|TEXT|必填|—|账号快照或服务身份|
|role|TEXT|必填|—|执行时岗位|
|at|INTEGER · 时间|必填|—|服务端记录时点|
|action|TEXT|必填|—|导入/发布/回退/核实/分配/释放/对账/授权/导出|
|object_type|TEXT|必填|—|受影响对象类型，逻辑引用|
|object_id|TEXT|必填|—|受影响对象ID或失败请求标识|
|result|TEXT|必填|—|成功/拒绝/失败|
|delta_json|TEXT · JSON|必填|—|变更前后标识、数量、版本、原因及范围，不存凭证|

## 二期　准用、计划占用与对账

### eligibility　准用规则

一个仓物、货主、保管者、状态和用途的某一有效期。

U(key_id,owner_id,keeper_id,status,purpose,valid_from)；有效区间不得重叠

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|key_id|TEXT|必填|FK → stock_key.id|仓库物料|
|owner_id|TEXT|必填|FK → party.id|货主|
|keeper_id|TEXT|必填|FK → party.id|保管者|
|status|TEXT|必填|—|金蝶库存状态|
|purpose|TEXT|必填|—|发货/生产|
|decision|TEXT|必填|—|允许/拒绝|
|valid_from|INTEGER · 时间|必填|—|含起点|
|valid_to|INTEGER · 时间|可空|—|不含终点，空为未截止|
|basis|TEXT|必填|—|审批依据及版本|
|approved_by|TEXT|必填|—|审批人账号快照|

### requirement　计划需求引用

一条交付批次或生产用料行的一次修订。

U(kind,doc_ref,line_ref,revision)；同来源仅一个生效版本

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|key_id|TEXT|必填|FK → stock_key.id|用料或发货仓物|
|kind|TEXT|必填|—|DELIVERY/PRODUCTION|
|doc_ref|TEXT|必填|—|交付批次号或生产计划号|
|line_ref|TEXT|必填|—|交付行标识或BOM组件行标识|
|revision|INTEGER|必填|—|来源版本号|
|bom_ref|TEXT|可空|—|生产必填，冻结BOM及工程版本|
|unit|TEXT|必填|—|需求单位，须与仓物一致|
|needed|INTEGER · Q4|必填|—|未履行需求，非负|
|due_at|INTEGER · 时间|必填|—|要求到货或计划完工时间|
|registered_at|INTEGER · 时间|必填|—|首次登记时间，改期沿用|
|state|TEXT|必填|—|试算/有效/已替代/关闭|

### allocation　占用记录

一个需求版本在一条明细上的一次分配。

U(request_key)；索引(line_id,state)、(need_id,state)

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|need_id|TEXT|必填|FK → requirement.id|需求版本|
|line_id|TEXT|必填|FK → stock_line.id|来源库存明细|
|policy_id|TEXT|必填|FK → eligibility.id|准用规则版本|
|check_id|TEXT|必填|FK → verification.id|有效核实记录|
|request_key|TEXT|必填|—|客户端业务请求幂等键|
|amount|INTEGER · Q4|必填|—|分配量，大于零；部分释放按拆分处理|
|state|TEXT|必填|—|建议/锁定/待回执/已匹配/释放/待复核|
|parent_id|TEXT|可空|FK → allocation.id|拆分或换版时指向原占用|
|erp_ref|TEXT|可空|—|金蝶锁定、领料或出库分录号|
|created_at|INTEGER · 时间|必填|—|创建时点|
|expires_at|INTEGER · 时间|可空|—|锁定失效时间，待回执不可自动释放|
|version|INTEGER|必填|—|状态并发版本，从1递增|

### reconcile　对账事件

金蝶单据行与一次占用的匹配或冲销证据。

U(event_key)；索引(allocation_id,occurred_at)

|字段|类型|空值|键|说明与约束|
|---|---|---|---|---|
|id|TEXT|必填|PK|稳定 UUID，生成后不可修改|
|allocation_id|TEXT|必填|FK → allocation.id|关联占用|
|set_id|TEXT|可空|FK → stock_set.id|能证明变动已被包含的新快照版本|
|event_key|TEXT|必填|—|账套、单据、行、事件序号与占用ID的幂等键|
|document_ref|TEXT|必填|—|单据类型、编号、行号|
|kind|TEXT|必填|—|锁定/出库/领料/解锁/冲销|
|amount|INTEGER · Q4|必填|—|正数，方向由事件类型确定|
|occurred_at|INTEGER · 时间|必填|—|业务发生时点|
|reverses_id|TEXT|可空|FK → reconcile.id|冲销指向原事件|
|evidence|TEXT|必填|—|证据来源、游标或人工核对依据|
|actor|TEXT|必填|—|服务身份或复核人|

## 关系索引

父端表示每个子记录可引用的父记录数。子端表示每个父记录可拥有的子记录数。审计对象为多态逻辑关联，无跨表强制外键。

|父表|父端|子表|外键|子端|
|---|---|---|---|---|
|org|1|warehouse|org_id|0..N|
|org|1|material|org_id|0..N|
|warehouse|1|stock_key|warehouse_id|0..N|
|material|1|stock_key|material_id|0..N|
|stock_key|1|eligibility|key_id|0..N|
|party|1|eligibility|owner_id|0..N|
|party|1|eligibility|keeper_id|0..N|
|ingest|0..1|ingest|corrects_id|0..N|
|ingest|1|stock_set|load_id|0..N|
|stock_key|1|stock_set|key_id|0..N|
|ingest|1|stock_line|load_id|0..N|
|stock_set|1|stock_line|set_id|0..N|
|party|1|stock_line|owner_id|0..N|
|party|1|stock_line|keeper_id|0..N|
|stock_key|1|active_stock|key_id|0..1|
|stock_set|1|active_stock|set_id|0..1|
|stock_line|1|verification|line_id|0..N|
|stock_key|1|requirement|key_id|0..N|
|requirement|1|allocation|need_id|0..N|
|stock_line|1|allocation|line_id|0..N|
|eligibility|1|allocation|policy_id|0..N|
|verification|1|allocation|check_id|0..N|
|allocation|0..1|allocation|parent_id|0..N|
|allocation|1|reconcile|allocation_id|0..N|
|stock_set|0..1|reconcile|set_id|0..N|
|reconcile|0..1|reconcile|reverses_id|0..N|
