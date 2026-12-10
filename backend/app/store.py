from uuid import uuid4

from boto3.dynamodb.types import TypeDeserializer, TypeSerializer


serialize = TypeSerializer().serialize
deserialize = TypeDeserializer().deserialize


def decode(item):
    return {key: deserialize(value) for key, value in item.items()}


def encode(item):
    return {key: serialize(value) for key, value in item.items()}


def key_for(collection, record_id, student_id=None):
    return {"pk": collection, "sk": f"{student_id}#{record_id}" if student_id else record_id}


def record(collection, record_id, fields, student_id=None):
    item = {**fields, **key_for(collection, record_id, student_id), "id": record_id}
    if student_id:
        item["student_id"] = student_id
    return {**item, "revision": uuid4().hex}


def revise(item, patch):
    return {**item, **patch, "revision": uuid4().hex}


class Store:
    def __init__(self, client, table_name):
        self.client = client
        self.table_name = table_name

    def get(self, collection, record_id, student_id=None):
        response = self.client.get_item(
            TableName=self.table_name, Key=encode(key_for(collection, record_id, student_id)),
            ConsistentRead=True,
        )
        return decode(response["Item"]) if "Item" in response else None

    def page(self, collection, *, student_id=None, after=None, limit=100):
        params = {
            "TableName": self.table_name,
            "KeyConditionExpression": "pk = :collection",
            "ExpressionAttributeValues": {":collection": serialize(collection)},
            "ConsistentRead": True,
            "Limit": limit,
        }
        if student_id:
            params["KeyConditionExpression"] += " AND begins_with(sk, :prefix)"
            params["ExpressionAttributeValues"][":prefix"] = serialize(f"{student_id}#")
        if after:
            params["ExclusiveStartKey"] = encode({"pk": collection, "sk": after})
        response = self.client.query(**params)
        next_key = response.get("LastEvaluatedKey")
        return [decode(item) for item in response["Items"]], deserialize(next_key["sk"]) if next_key else None

    def operation(self, action, item, previous=None):
        params = {"TableName": self.table_name}
        if action == "Put":
            params["Item"] = encode(item)
        else:
            params["Key"] = encode({key: item[key] for key in ("pk", "sk")})

        if previous is None:
            params["ConditionExpression"] = "attribute_not_exists(pk)"
        elif "revision" in previous:
            params["ConditionExpression"] = "revision = :revision"
            params["ExpressionAttributeValues"] = {":revision": serialize(previous["revision"])}
        else:
            params["ConditionExpression"] = "attribute_exists(pk) AND attribute_not_exists(revision)"
        return {action: params}

    def put(self, item, previous=None):
        return self.operation("Put", item, previous)

    def delete(self, item):
        return self.operation("Delete", item, item)

    def guard(self, item):
        return self.operation("ConditionCheck", item, item)

    def commit(self, *operations):
        if operations:
            if len(operations) == 1:
                action, params = next(iter(operations[0].items()))
                if action == "Put":
                    self.client.put_item(**params)
                    return
                if action == "Delete":
                    self.client.delete_item(**params)
                    return
            self.client.transact_write_items(TransactItems=list(operations))
